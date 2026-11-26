/* GPU 特效层 v2（特效 v2 · A 风格化二次元；doc/twin-spire/art/特效规范_v2.md、特效设计研究_v1.md）。
 * 一个模块两用：游戏里由全局舞台挂成世界层（stage.js attachVfxLayers），小样（doc/twin-spire/art/特效小样_v2）打包同一份源码。
 * v1（解析基本形拼接）→ v2：
 *   - 形状：程序生成的距离场图集（src/render/fx2/atlas.js；"先弧再尖"的曲线剪影）+ 解析圆点 / 细环 / 光痕；
 *   - 着色：两张滚动噪声相乘 → 渐变映射分 3 阶 + 彩色描边 + 亮芯 + 硬边侵蚀（消失靠"被吃掉"，不靠整体变淡）+ 有限动画（hold：缩放按 1/24 秒跳）；
 *   - 拖尾：条带网格（剑弧、弹道、星丝），尾部先侵蚀，两端渐隐；
 *   - 读场景：冲击环扭曲、热浪、冲击帧（只压暗不全黑、入 1 帧 → 峰 1 帧 → 出 1 帧、径向轻重；只给稀有收尾 / 合体技；减少闪烁时关）。
 * 对外接口与 v1 相同（stage.js / vfx_play.js / boss_fx.js / 小样不用改）：createVfx / createVfxGL(upload, draw) / setUnit / unitFx / screen / slow / freeze /
 *   group / cue / onCue / muteAttacks / forceTier / palette / GLSL_STATUS / paletteFromTokens / FIRE_SCHEMES …；旧的 spawn({ k: K.DOT … }) 走兼容层。
 * 帧率：自己没有循环。有瞬时东西时 busy() = true（舞台升到动作帧率，播完回待机）；常驻状态跟舞台的帧走（待机 30fps），省电时时间不走。
 * 本文件不 import 任何游戏模块（小样用 esbuild 打成 IIFE）。
 */
import { CELL_OF, SHAPES, ATLAS, NOISE, RAMP_W, RAMP_ROWS, buildNoise, buildRamps, makeAtlasJob, cellTable } from './fx2/atlas.js';
import { SP_FL, ST_FL, DS_FL, STRIP_PAD, F, ANALYTIC, SP_VS, SP_FS, ST_VS, ST_FS, DS_VS, DS_FS } from './fx2/shaders.js';
import { R, rowsFromPalette } from './fx2/palette.js';
import { F3, EMIT_MASK, ANALYTIC3, SP3_FS, ST3_FS, BL_VS, BLUR_FS, COMP_FS } from './fx2/shaders3.js';   // 特效精修 v3：缺省 look 即用；显式 look === 'v2' 才不编译

export { F, R, SHAPES, CELL_OF, ANALYTIC, F3, ANALYTIC3 };

/* ───────── v1 兼容：基本形种类（boss_fx.js 等旧调用方用；新母题不用） ───────── */
export const K = Object.freeze({ DOT: 0, SPARK: 1, STAR: 2, RING: 3, FLAME: 4, PETAL: 5, CASING: 6, FLASH: 7, BEAM: 8, ARC: 9, HEX: 10, SIGIL: 11, FLARE: 12, SHARD: 13 });
export const KIND_NAMES = Object.freeze(Object.keys(K));
/** v2 没有"按种类放大四边形"这回事（距离场留白固定在图集里）；保留导出给旧工具。 */
export const KIND_PAD = Object.freeze(Object.fromEntries(KIND_NAMES.map((n) => [n, 1])));
/** 形状 → 统计用的"种类族"（spawned() 按旧种类名累计：测试采样器 battle_lib 按 ARC / FLASH / BEAM / SPARK / SHARD / STAR / SIGIL 判命中、引爆、翻开）。 */
const FAMILY = {
  crescent: 'ARC', slashFan: 'ARC', burstDir: 'FLASH', burst8: 'FLASH', glint: 'STAR', moon: 'FLASH', blast: 'FLASH', flame0: 'FLAME', flame1: 'FLAME', speedFan: 'SPARK', rose: 'PETAL',
  muzzle: 'FLARE', shard0: 'SHARD', shard1: 'SHARD', shard2: 'SHARD', puff0: 'FLASH', puff1: 'FLASH', petal: 'PETAL', bullet: 'CASING', crack: 'RING', sigil: 'SIGIL', ember: 'DOT', tear: 'SPARK',
  brushRing: 'RING', heart: 'FLAME', hex: 'HEX', thorn: 'SHARD', sword: 'SPARK', scope: 'SIGIL', icicle: 'SHARD', frost: 'STAR',
};

/** 火焰配色方案（制作人 2026-11-21 定稿：B 橙黄 + 粉红边缘渐变；A / C 只留给小样对照）。令牌 --fx-fire<方案>-1..4 = 焰芯 / 中段 / 外缘与焰尖 / 烟与余烬。 */
export const FIRE_SCHEMES = Object.freeze({ A: '橙黄（原）', B: '橙黄 + 粉红渐变（定稿）', C: '粉金：桃橙 + 洋红焰尖' });
export const fireTokenKeys = (s) => ({ fire1: '--fx-fire' + s + '-1', fire2: '--fx-fire' + s + '-2', fire3: '--fx-fire' + s + '-3', fire4: '--fx-fire' + s + '-4' });

/** 画质档：cap = 精灵池上限，k = 发射量系数，status = 常驻附着世界层部分的不透明度系数，dist = 扭曲 / 冲击帧开关。 */
export const VFX_QUALITY = Object.freeze({
  high: Object.freeze({ cap: 1024, k: 1, status: 1, dist: 1 }),
  mid: Object.freeze({ cap: 640, k: 0.7, status: 1, dist: 1 }),
  low: Object.freeze({ cap: 360, k: 0.45, status: 0.6, dist: 0 }),
});

const CAP_MAX = 1024, SP_MAX = 1600, ST_MAX = 96, ST_VMAX = 24576, DS_MAX = 40;
const TAU = Math.PI * 2;
const WHITE = [1, 1, 1];
/** 语义层（小样"分层显示"）。 */
export const TAG = Object.freeze({ core: 1, glow: 2, shape: 4, spark: 8, smoke: 16, shock: 32, decal: 64, post: 128 });
export const TAG_NAMES = Object.freeze({ core: '核心', glow: '光', shape: '形状', spark: '火花', smoke: '烟', shock: '冲击波', decal: '贴花', post: '后效' });

/* ───────── 小工具 ───────── */
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
export function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const packRGB = (c) => (c ? Math.round(clamp01(c[0]) * 255) * 65536 + Math.round(clamp01(c[1]) * 255) * 256 + Math.round(clamp01(c[2]) * 255) : 16777215);
const cellName = (c) => SHAPES[c] || (c === ANALYTIC.dot ? 'dot' : c === ANALYTIC.ring ? 'ring' : c === ANALYTIC3.glow ? 'glow' : c === ANALYTIC3.flame ? 'flame' : c === ANALYTIC3.iceCrystal ? 'iceCrystal' : c === ANALYTIC3.iceBlock ? 'iceBlock' : 'capsule');

/**
 * 建一个特效引擎（纯 CPU 部分；GL 见 createVfxGL）。
 * @param {object} [o]  quality 'high' | 'mid' | 'low'；anchor (ref, part, out) → bool；scaleOf (ref) → number；palette；prepare（false = 不在空闲时预生成图集）
 */
export function createVfx(o) {
  o = o || {};
  let Q = VFX_QUALITY[o.quality] || VFX_QUALITY.high, qName = VFX_QUALITY[o.quality] ? o.quality : 'high';
  let anchorFn = o.anchor || null, scaleFn = o.scaleOf || null;

  /* —— 精灵池（对象池，热路径不 new） —— */
  const POOL = []; for (let i = 0; i < CAP_MAX; i++) POOL.push({ alive: false });
  const act = [];
  const GLIVE = new Int32Array(64);
  const SPAWNED = {}; for (const n of KIND_NAMES) SPAWNED[n] = 0;
  let gNext = 0;

  const strips = [], dists = [], emitters = [];
  let impact = null;

  const T = { t: 0, slowK: 1, slowLeft: 0, freezeLeft: 0, statusT: 0 };
  let timeK = 1, forceTier = null, reduceFlash = false;
  let look = o.look === 'v2' ? 'v2' : 'v3';   // 特效精修 v3 为常态（精修母题 + 着色 + 自发光泛光）；只有显式 'v2' 才走旧观感
  const bloom3 = { k1: 0.34, k2: 0.4, dark: 1.0, on: true };   // v3 泛光合成量（窄 / 宽 / 垫暗），小样调参用

  const SCR = { flash: null, streak: null, zoom: null, dim: null, bloom: null };
  const screenOut = { fx: 0.5, fy: 0.5, fr: 0.3, fk: 0, fc: [1, 1, 1], sx: 0.5, sy: 0.5, sk: 0, sc: [1, 1, 1], zx: 0.5, zy: 0.5, zk: 1, dim: 0, bloom: 0, active: false };

  const units = new Map();
  const unitFxOut = { burn: 0, ignite: 0, vuln: 0, weak: 0, frost: 0, frozen: 0, t: 0 };
  let palette = o.palette ? withDeep(Object.assign(defaultPalette(), o.palette)) : defaultPalette();
  let rampRev = 1, rampData = null;
  const cues = [];

  function setQuality(q) { if (VFX_QUALITY[q]) { Q = VFX_QUALITY[q]; qName = q; } }

  /* ───────── 精灵 ─────────
   * p：cell（形状名 / 'dot' | 'ring' | 'capsule'）、x y、vx vy、gx gy（重力 px/s²）、k（阻尼 1/s）、life、delay、
   *    s（半宽，设计 px）、s1、sp（缩放缓动幂，大 = 快）、sy（纵横比）、rot、vrot、align（朝速度）、stretch（沿速度拉长）、hold（有限动画：年龄按 hold 秒量化）、
   *    row、row2、flags（F.*）、tint [r,g,b]（乘色；F.TINT 时 = 主体色）、tint2（F.TINT 时 = 芯色）、a、fi（淡入占寿命）、fo（从多少开始淡出）、
   *    e0 e1 es ep（侵蚀：寿命 es 起 e0 → e1，幂 ep）、edge outline core（设计 px）、heatOff heatK noiseK add、nScale nScroll seed、warp、ringTh、lit、
   *    path(u, out)（可选：按寿命进度写位置，覆盖解析运动）、layer 'under' | 'low' | 'high'、tag（语义层）、g（预算组）。
   * 旧接口：给了 p.k（K.*）而没给 cell 时按 v1 参数翻译（兼容层）。返回元素（或 −1）。 */
  function spawn(p) {
    if (p.cell == null && p.k != null) return spawnV1(p);
    const g = p.g > 0 && p.g < 64 ? p.g : 0;
    let e = null;
    if (act.length >= Q.cap) {
      let best = -1, bestL = Infinity;
      for (let i = 0; i < act.length; i++) { const x = act[i], r = x.life + x.delay - (T.t - x.born); if (r < bestL) { bestL = r; best = i; } }
      if (best < 0) return -1;
      e = act[best]; GLIVE[e.g]--; act[best] = act[act.length - 1]; act.pop();
    } else {
      for (let i = 0; i < CAP_MAX; i++) if (!POOL[i].alive) { e = POOL[i]; break; }
      if (!e) return -1;
    }
    const cell = typeof p.cell === 'number' ? p.cell : ANALYTIC[p.cell] != null ? ANALYTIC[p.cell] : CELL_OF[p.cell] != null ? CELL_OF[p.cell] : ANALYTIC3[p.cell] != null ? ANALYTIC3[p.cell] : ANALYTIC.dot;
    e.alive = true; e.g = g; GLIVE[g]++;
    e.cell = cell; e.born = T.t; e.delay = p.delay > 0 ? p.delay : 0; e.life = p.life > 0 ? p.life : 0.3;
    e.x = p.x || 0; e.y = p.y || 0; e.vx = p.vx || 0; e.vy = p.vy || 0; e.gx = p.gx || 0; e.gy = p.gy || 0; e.k = p.k || 0;
    e.s0 = p.s != null ? p.s : 20; e.s1 = p.s1 != null ? p.s1 : e.s0; e.sp = p.sp || 2; e.sy = p.sy || 1;
    e.rot = p.rot || 0; e.vrot = p.vrot || 0; e.align = !!p.align; e.stretch = p.stretch || 0; e.hold = p.hold || 0;
    e.row = p.row || 0; e.row2 = p.row2 != null ? p.row2 : e.row; e.flags = p.flags || 0;
    const t = p.tint || null; e.tr = t ? t[0] : 1; e.tg = t ? t[1] : 1; e.tb = t ? t[2] : 1; e.c2 = packRGB(p.tint2 || null);
    e.a = p.a != null ? p.a : 1; e.fi = p.fi != null ? p.fi : 0.06; e.fo = p.fo != null ? p.fo : 0.75;
    e.e0 = p.e0 || 0; e.e1 = p.e1 != null ? p.e1 : 0; e.es = p.es != null ? p.es : 0.45; e.ep = p.ep || 1;
    e.edge = p.edge || 0; e.outline = p.outline || 0; e.core = p.core || 0;
    e.heatOff = p.heatOff || 0; e.heatK = p.heatK != null ? p.heatK : 1; e.noiseK = p.noiseK != null ? p.noiseK : 0.2; e.add = p.add || 0;
    e.nScale = p.nScale || 1; e.nScroll = p.nScroll || 0; e.seed = p.seed != null ? p.seed : (e.born * 7.31 + act.length * 0.618) % 1;
    e.warp = p.warp || 0; e.ringTh = p.ringTh || 1; e.lit = p.lit ? 1 : 0; e.path = p.path || null;
    e.layer = p.layer === 'under' ? 0 : p.layer === 'low' ? 1 : 2; e.tag = TAG[p.tag] || TAG.core;
    act.push(e);
    SPAWNED[FAMILY[SHAPES[cell]] || (cell === ANALYTIC.dot ? 'DOT' : cell === ANALYTIC.ring ? 'RING' : 'SPARK')]++;
    return e;
  }
  /** v1 参数 → v2 元素（自定颜色走 F.TINT；c = 主体、c2 = 芯）。 */
  const V1CELL = ['dot', 'capsule', 'glint', 'ring', 'flame0', 'petal', 'bullet', 'dot', 'capsule', 'crescent', 'hex', 'sigil', 'muzzle', 'shard0'];
  function spawnV1(p) {
    const k = p.k | 0, c = p.c || WHITE, fade = p.fade | 0;
    return spawn({
      cell: V1CELL[k] || 'dot', x: p.x, y: p.y, vx: p.vx, vy: p.vy, gx: p.ax || 0, gy: p.ay || 0, k: p.drag || 0,
      life: p.life, delay: p.delay, s: p.s, s1: p.s1, sy: p.sy, rot: p.rot, vrot: p.vrot, align: !!p.spin || k === K.SPARK,
      flags: F.TINT | (k === K.RING || k === K.DOT ? 0 : F.CEL2), tint: c, tint2: p.c2 || c, a: p.a != null ? p.a : 1, add: p.add != null ? Math.min(p.add, 0.45) : 0.3,
      fi: fade === 1 ? 0.1 : 0.06, fo: fade === 3 ? 0.6 : fade === 1 ? 0.25 : 0.4, core: k === K.RING ? 0 : 1.2, outline: k === K.RING || k === K.DOT ? 0 : 1, lit: p.lit,
      ringTh: k === K.RING ? Math.max(0.5, (p.p0 || 0.12) / 0.07) : 1, layer: p.under ? 'under' : 'high', tag: 'spark', g: p.g,
    });
  }

  /* ───────── 条带 ─────────
   * p：segs、life、delay、path(s, age, u, out)（s 0 尾 → 1 头；写 out.x / out.y，返回 false = 这一刻没有）、width(s, age, u) → 内半宽（设计 px）、
   *    row row2 flags tint a fi fo e0 e1 es ep heatOff heatK noiseK add scroll seed tag。 */
  function strip(p) {
    if (strips.length >= ST_MAX) strips.shift();
    const s = Object.assign({ segs: 24, life: 0.3, delay: 0, row: 0, flags: F.CEL3, a: 1, fi: 0, fo: 0.8, e0: 0, e1: 0, es: 0.42, ep: 1,
      heatOff: 0, heatK: 1, noiseK: 0.25, add: 0, scroll: 1.5, seed: (T.t * 3.7 + strips.length * 0.29) % 1, tag: 'core' }, p);
    s.row2 = p.row2 != null ? p.row2 : s.row; s.born = T.t; s.tagBit = TAG[s.tag] || TAG.core; s.under = p.layer === 'under';
    const tt = p.tint; s.tr = tt ? tt[0] : 1; s.tg = tt ? tt[1] : 1; s.tb = tt ? tt[2] : 1;
    strips.push(s); SPAWNED[p.fam || 'ARC']++;
    return s;
  }
  /** 扭曲：kind 'ring'（冲击环 r0 → r1）/ 'haze'（热浪椭圆）。strength = 偏移屏幕像素。 */
  function distort(p) { if (dists.length >= DS_MAX - 2) dists.shift(); dists.push(Object.assign({ kind: 'ring', r0: 20, r1: 200, w: 0.12, strength: 10, life: 0.4, delay: 0, sy: 1, a: 1, tag: 'shock' }, p, { born: T.t })); }
  /** 冲击帧（只给稀有收尾 / 合体技）：x y = 命中点（径向轻重的中心）；row = 亮部推向的芯色行，row2 = 暗部的偏靛色行；th = 亮度阈值。减少闪烁时不放。 */
  function impactFrame(p) { if (reduceFlash) return; impact = Object.assign({ x: 800, y: 450, delay: 0, row: R.star, row2: R.ink, th: 0.6, a: 1 }, p, { born: T.t }); }
  const IMPACT_DUR = 0.05;   // 入 1 帧 → 峰 1 帧 → 出 1 帧（60fps）

  function emit(e) {
    e.t = -(e.delay || 0); e.dur = e.dur > 0 ? e.dur : 0.3; e.done = false;
    emitters.push(e);
    return e;
  }

  /* ───────── 推进 ───────── */
  function step(dtWall, statusDt) {
    if (statusDt == null) statusDt = dtWall;
    if (timeK !== 1) { dtWall *= timeK; statusDt *= timeK; }
    T.statusT += statusDt;
    rimLive = 0;
    for (const [ref, u] of units) { if (u.ignite > 0) u.ignite = Math.max(0, u.ignite - dtWall / 0.45); if (u.rim > 0) { u.rim = Math.max(0, u.rim - dtWall / RIM_DUR); if (u.rim > 0) rimLive++; else if (u.temp) units.delete(ref); } }
    stepScreen(dtWall);
    let dt = dtWall;
    if (T.freezeLeft > 0) { const f = Math.min(T.freezeLeft, dt); T.freezeLeft -= f; dt -= f; }
    if (T.slowLeft > 0) { const s = Math.min(T.slowLeft, dt); T.slowLeft -= s; dt = (dt - s) + s * T.slowK; }
    if (dt <= 0) return busy();
    T.t += dt;
    for (let j = emitters.length - 1; j >= 0; j--) {
      const e = emitters[j];
      e.t += dt;
      if (e.t < 0) continue;
      const u = clamp01(e.t / e.dur);
      let keep = true;
      try { keep = e.tick ? e.tick(e, dt, u) !== false : true; } catch (err) { keep = false; report(err); }
      if (!keep || e.t >= e.dur) { e.done = true; if (e.end) { try { e.end(e); } catch (err) { report(err); } } emitters.splice(j, 1); }
    }
    for (let i = act.length - 1; i >= 0; i--) {
      const e = act[i];
      if (T.t - e.born - e.delay >= e.life) { e.alive = false; e.path = null; GLIVE[e.g]--; act[i] = act[act.length - 1]; act.pop(); }
    }
    for (let i = strips.length - 1; i >= 0; i--) { const s = strips[i]; if (T.t - s.born - s.delay >= s.life) strips.splice(i, 1); }
    for (let i = dists.length - 1; i >= 0; i--) { const d = dists[i]; if (T.t - d.born - d.delay >= d.life) dists.splice(i, 1); }
    if (impact && T.t - impact.born - impact.delay >= IMPACT_DUR) impact = null;
    return busy();
  }

  /* ───────── 屏幕级瞬时量（同 v1） ───────── */
  function env(e) {
    const u = e.t / e.dur;
    if (u < 0.12) return u / 0.12;
    const h = e.hold || 0;
    if (u < 0.12 + h) return 1;
    const v = (u - 0.12 - h) / Math.max(0.01, 1 - 0.12 - h);
    return (1 - v) * (1 - v);
  }
  function stepScreen(dt) {
    let any = false;
    const so = screenOut;
    so.fk = 0; so.sk = 0; so.zk = 1; so.dim = 0; so.bloom = 0;
    for (const key in SCR) {
      const e = SCR[key];
      if (!e) continue;
      e.t += dt;
      if (e.t >= e.dur) { SCR[key] = null; continue; }
      any = true;
      const v = env(e);
      if (key === 'flash') { so.fx = e.x; so.fy = e.y; so.fr = e.r; so.fk = e.k * v * (reduceFlash ? 0.4 : 1); so.fc = e.c; }
      else if (key === 'streak') { so.sx = e.x; so.sy = e.y; so.sk = e.k * v; so.sc = e.c; }
      else if (key === 'zoom') { so.zx = e.x; so.zy = e.y; so.zk = 1 + (e.k - 1) * v; }
      else if (key === 'dim') so.dim = e.k * v;
      else if (key === 'bloom') so.bloom = e.k * v;
    }
    so.active = any;
  }
  function screen(s) {
    for (const key in s) {
      const e = s[key];
      if (!e || !(key in SCR)) continue;
      SCR[key] = Object.assign({ t: 0, dur: 0.4, k: 1, x: 800, y: 450, r: 300, c: WHITE }, e);
    }
  }
  function slow(k, dur) { T.slowK = k > 0 ? k : 1; T.slowLeft = Math.max(T.slowLeft, dur || 0); warped(); }
  function freeze(ms) { T.freezeLeft = Math.max(T.freezeLeft, (ms || 0) / 1000); warped(); }
  /* —— 导演时钟（特效 v2 · 敌人母题 + 演员跟慢放，2026-11-21）：顿帧（freeze）与慢放（slow）是全场同一条时间扭曲；
   *    特效按它推进，演员（stage/cast.js 订阅 onWarp → renderer 速度）和音效（audio/battle_view.js 用 wallOf 把"特效时间里的 at"换成墙钟）跟着走。
   *    顿帧期间导演时间不走；之后慢放窗口里按 slowK 走；再之后 1:1。 */
  const warpFns = [];
  function warpState() { return { freeze: T.freezeLeft, slow: T.slowLeft, k: T.slowK }; }
  function warped() { if (!warpFns.length) return; const w = warpState(); for (let i = 0; i < warpFns.length; i++) { try { warpFns[i](w); } catch (err) { report(err); } } }
  /** 导演时间里 d 秒之后的那一刻，在墙钟上是几秒之后（按当前已知的顿帧 + 慢放）。 */
  function wallOf(d) {
    if (!(d > 0)) return d || 0;
    let w = T.freezeLeft;
    const slowDir = T.slowLeft * T.slowK;
    if (T.slowLeft > 0 && T.slowK > 0 && T.slowK < 1) { if (d <= slowDir) return w + d / T.slowK; return w + T.slowLeft + (d - slowDir); }
    return w + d;
  }

  /* ───────── 单位状态（常驻附着，同 v1 接口） ───────── */
  function setUnit(ref, st) {
    if (!st) { const had = units.delete(ref); return had; }
    let u = units.get(ref);
    if (!u) { u = { burn: 0, p1: 0, p2: 0, vuln: 0, weak: 0, block: 0, ward: 0, dazed: 0, frost: 0, frozen: 0, armor: 0, ignite: 0, rim: 0, seed: hashStr(String(ref)) % 997 }; units.set(ref, u); }
    u.temp = false;
    const burn = st.burn | 0, p1 = st.p1 | 0, p2 = st.p2 | 0, vuln = st.vuln | 0, weak = st.weak | 0, block = st.block | 0;
    const ward = Math.max(0, Math.min(100, +st.ward || 0)), dazed = st.dazed ? 1 : 0;   // v1.8 首领星障（%）/ 失衡（特效美术 2026-11-22）
    const frost = st.frost | 0, frozen = st.frozen ? 1 : 0, armor = st.armor | 0;   // 凛：冻伤层数 / 冻结 / 霜铠层数（特效美术 2026-11-23）
    if (u.burn === burn && u.p1 === p1 && u.p2 === p2 && u.vuln === vuln && u.weak === weak && u.block === block && u.ward === ward && u.dazed === dazed &&
      u.frost === frost && u.frozen === frozen && u.armor === armor) return false;
    if (burn > u.burn) u.ignite = 1;
    u.burn = burn; u.p1 = p1; u.p2 = p2; u.vuln = vuln; u.weak = weak; u.block = block; u.ward = ward; u.dazed = dazed;
    u.frost = frost; u.frozen = frozen; u.armor = armor;
    return true;
  }
  function clearUnits() { units.clear(); charges.clear(); lastCharge.clear(); }

  /* —— 敌人蓄力（战斗视觉岗留的钩子 gs.vfx.chargeTell，特效美术 2026-11-22）：状态驱动、值不变不调；常驻部分在 packStatus 里随状态时间画（静止 / 省电时不走、
   *    不让 busy() 变 true），只有状态切换那一下放一次性元素。info = { n, move, target, dmg, final }：n = 几轮后出手（1 = 这一轮 = final）。
   *    n ≤ 2：身上的光开始往胸口聚拢（洋红绯 --fx-foe-warn）；final：聚拢加快加大 + 被打的人脚下一圈预警环；null：收掉（打断的爽感演出由 fx 的 intentBroken / guardBreak 放）。 —— */
  const charges = new Map(), lastCharge = new Map();
  function chargeTargets(info) {
    if (Array.isArray(info.cands) && info.cands.length) return info.cands.filter((r) => r === 'p1' || r === 'p2');
    const t = info.target;
    return t === 'both' ? ['p1', 'p2'] : t === 'p1' || t === 'p2' ? [t] : [];
  }
  function chargeTell(eid, info) {
    if (!eid) return;
    const prev = charges.get(eid) || null;
    if (!info || !(info.n >= 1)) {
      if (prev) { charges.delete(eid); lastCharge.set(eid, { info: prev, t: T.t }); }
      return;
    }
    const st = { n: info.n | 0, final: !!info.final || (info.n | 0) === 1, tgts: chargeTargets(info), seed: hashStr('chg' + eid) % 997 };
    if (prev && prev.n === st.n && prev.final === st.final && prev.tgts.join() === st.tgts.join()) return;
    charges.set(eid, st);
    if (!anchorFn) return;
    const c = { x: 0, y: 0 };
    if (!anchorFn(eid, 'chest', c)) return;
    const k = scaleFn ? scaleFn(eid) || 1 : 1;
    if (st.n <= 2 && (!prev || prev.n > 2)) {   // 开始聚拢：一圈星芒往胸口收
      for (let i = 0; i < 6; i++) {
        const an = (i / 6) * Math.PI * 2, d = 110 * k, x0 = c.x + Math.cos(an) * d, y0 = c.y + Math.sin(an) * d * 0.7;
        spawn({ cell: 'glint', x: x0, y: y0, vx: (c.x - x0) / 0.32, vy: (c.y - y0) / 0.32, life: 0.32, delay: i * 0.02, s: 9 * k, s1: 4 * k, row: R.foeWarn, flags: F.CEL3, outline: 1.2, core: 1, fi: 0.1, fo: 0.8, tag: 'spark', seed: (i * 0.17) % 1 });
      }
    }
    if (st.final && !(prev && prev.final)) {   // 进入出手轮：胸口一下爆闪 + 每个被打的人脚下预警环往里收（落定成常驻环）
      spawn({ cell: 'burst8', x: c.x, y: c.y, s: 18 * k, s1: 44 * k, sp: 7, life: 0.2, row: R.foeWarn, flags: F.CEL3, outline: 2, core: 2, e1: 1.05, es: 0.45, hold: 1 / 24, tag: 'core', seed: 0.3 });
      const f = { x: 0, y: 0 };
      for (const r of st.tgts) {
        if (!anchorFn(r, 'foot', f)) continue;
        const kr = scaleFn ? scaleFn(r) || 1 : 1;
        spawn({ cell: 'brushRing', x: f.x, y: f.y, s: 150 * kr / 0.72, s1: 70 * kr / 0.72, sp: 3, sy: 0.3, life: 0.3, row: R.foeWarn, flags: F.CEL3, outline: 1.6, core: 0, e1: 1.05, es: 0.3, layer: 'under', tag: 'shock', seed: 0.5 });
      }
    }
  }
  /** 当前（或 1.5 秒内刚收掉的）蓄力信息：打断演出据此决定要不要放"蓄力光被打散"。 */
  function chargeOf(eid) {
    const c = charges.get(eid);
    if (c) return c;
    const l = lastCharge.get(eid);
    return l && T.t - l.t < 1.5 ? l.info : null;
  }
  function packCharge(layer, t, qs) {
    for (const [eid, st] of charges) {
      if (st.n > 2 || !anchorFn(eid, 'chest', AP)) continue;
      const s = scaleFn ? scaleFn(eid) || 1 : 1, fin = st.final;
      if (layer === 1) {
        // 聚拢：一圈小星芒沿螺旋往胸口收（周而复始），出手轮更快、更多、更大；胸口一颗慢慢脉动的核
        const n = fin ? 8 : 5, sp = fin ? 1.1 : 0.6, R0 = (fin ? 92 : 78) * s;
        for (let j = 0; j < n; j++) {
          const ph = (t * sp + j / n + st.seed * 0.01) % 1, an = j * 2.4 + ph * 2.2 + st.seed;
          J.cell = CELL_OF.glint; J.x = AP.x + Math.cos(an) * R0 * (1 - ph); J.y = AP.y + Math.sin(an) * R0 * (1 - ph) * 0.7; J.sx = J.sy = (fin ? 10 : 7) * s * (0.6 + 0.4 * (1 - ph)); J.rot = 0;
          J.row = J.row2 = R.foeWarn; J.flags = F.CEL3; J.a = Math.sin(Math.PI * ph) * qs; J.outline = 1.2; J.core = 1; J.add = 0.1; J.t = t; J.seed = (j * 0.13) % 1;
          pushJ();
        }
        J.cell = CELL_OF.glint; J.x = AP.x; J.y = AP.y; J.sx = J.sy = (fin ? 17 : 11) * s * (1 + 0.12 * Math.sin(t * (fin ? 7 : 4))); J.rot = t * 0.6;
        J.row = J.row2 = R.foeWarn; J.flags = F.CEL3; J.a = (fin ? 0.95 : 0.7) * qs; J.outline = 1.6; J.core = 1.4; J.add = 0.12; J.t = t; J.seed = 0.21;
        pushJ();
      } else if (fin) {
        // 预警环：被打的人脚下一圈压扁的洋红绯环（慢转 + 轻脉动）+ 内圈细环反转
        for (const r of st.tgts) {
          if (!anchorFn(r, 'foot', AP2)) continue;
          const kr = scaleFn ? scaleFn(r) || 1 : 1;
          J.cell = CELL_OF.brushRing; J.x = AP2.x; J.y = AP2.y; J.sx = 74 * kr * (1 + 0.05 * Math.sin(t * 4)); J.sy = 22 * kr * (1 + 0.05 * Math.sin(t * 4)); J.rot = t * 0.5;
          J.row = J.row2 = R.foeWarn; J.flags = F.CEL3; J.a = 0.85 * qs; J.outline = 1.4; J.core = 0; J.add = 0.1; J.t = t; J.seed = 0.37;
          pushJ();
          J.sx = 50 * kr; J.sy = 15 * kr; J.rot = -t * 0.8; J.a = 0.55 * qs; J.seed = 0.61;
          pushJ();
        }
      }
    }
  }
  function ignite(ref) { const u = units.get(ref); if (u) u.ignite = 1; }
  /** 施放者剪影描边光（技能 / 能力 / 增益生效那一下，制作人 2026-11-21："不要一大团雾状光把人包住"）：演员着色器里沿剪影外缘一线暖白细光，0.6 秒淡出。 */
  let rimLive = 0;
  const RIM_DUR = 0.6;
  function rim(ref, k) {
    if (!ref) return;
    let u = units.get(ref);
    if (!u) { u = { burn: 0, p1: 0, p2: 0, vuln: 0, weak: 0, block: 0, ward: 0, dazed: 0, frost: 0, frozen: 0, armor: 0, ignite: 0, rim: 0, seed: hashStr(String(ref)) % 997, temp: true }; units.set(ref, u); }
    u.rim = Math.max(u.rim, k == null ? 1 : k); rimLive++;
  }
  function unitFx(ref) {
    const u = units.get(ref);
    if (!u) return null;
    const out = unitFxOut;
    out.burn = u.burn > 0 ? Math.min(1, 0.3 + 0.12 * u.burn) : 0;
    // 易伤通道顺带编码描边光（不改舞台 / 演员着色器的 uniform）：z ≥ 0.95 = 易伤开 + 描边光 (z − 1) / 0.9；z < 0.5 = 只有描边光 z / 0.45
    const rk = u.rim > 0 ? Math.sin(Math.PI * Math.min(1, (1 - u.rim) * 1.6 + 0.08)) * Math.min(1, u.rim * 3) : 0;
    out.ignite = u.ignite; out.vuln = u.vuln > 0 ? 1 + rk * 0.9 : rk * 0.45; out.weak = u.weak > 0 ? 1 : 0;
    out.frost = look === 'v3' && u.frost > 0 ? Math.min(1, 0.28 + 0.12 * u.frost) : 0;
    out.frozen = look === 'v3' && u.frozen > 0 ? 1 : 0;
    out.t = T.statusT + u.seed * 0.37;
    return out.burn || out.vuln || out.weak || out.ignite || out.frost || out.frozen ? out : null;
  }

  /* ───────── 打包 ───────── */
  const SP = new Float32Array(SP_MAX * SP_FL), ST = new Float32Array(ST_VMAX * ST_FL), DS = new Float32Array(DS_MAX * DS_FL);
  const pk = { sp: SP, st: ST, ds: DS, under: 0, over: 0, nUnder: 0, nLow: 0, nHigh: 0, nStripU: 0, nStrip: 0, nDist: 0, nImpact: 0, nEmit: 0 };
  let w = 0, tagMask = 0xffff, em = 0;   // em = 本帧带自发光标志的实例 / 条带数（v3 泛光只在 > 0 的帧跑）
  const J = { x: 0, y: 0, sx: 0, sy: 0, rot: 0, cell: 0, row: 0, row2: 0, flags: 0, r: 1, g: 1, b: 1, a: 1, ero: 0, edge: 0, outline: 0, core: 0, heatOff: 0, heatK: 1, noiseK: 0.2, add: 0, t: 0, seed: 0, nScale: 1, nScroll: 0, warp: 0, ringTh: 1, c2: 16777215, lit: 0 };
  function pushJ() {
    if (w >= SP_MAX) return;
    const o = w * SP_FL;
    SP[o] = J.x; SP[o + 1] = J.y; SP[o + 2] = J.sx; SP[o + 3] = J.sy;
    SP[o + 4] = J.rot; SP[o + 5] = J.cell; SP[o + 6] = J.row + RAMP_ROWS * J.row2; SP[o + 7] = J.flags;
    SP[o + 8] = J.r; SP[o + 9] = J.g; SP[o + 10] = J.b; SP[o + 11] = J.a;
    SP[o + 12] = J.ero; SP[o + 13] = J.edge; SP[o + 14] = J.outline; SP[o + 15] = J.core;
    SP[o + 16] = J.heatOff; SP[o + 17] = J.heatK; SP[o + 18] = J.noiseK; SP[o + 19] = J.add;
    SP[o + 20] = J.t; SP[o + 21] = J.seed; SP[o + 22] = J.nScale; SP[o + 23] = J.nScroll;
    SP[o + 24] = J.warp; SP[o + 25] = J.ringTh; SP[o + 26] = J.c2; SP[o + 27] = J.lit;
    w++;
    if (J.flags & EMIT_MASK) em++;
  }
  function resetJ() { J.r = J.g = J.b = 1; J.ero = 0; J.edge = 0; J.heatOff = 0; J.heatK = 1; J.noiseK = 0.15; J.add = 0; J.nScale = 1; J.nScroll = 0; J.warp = 0; J.ringTh = 1; J.c2 = 16777215; J.lit = 0; }
  const PP = { x: 0, y: 0 };
  /** 元素在年龄 age 的位置（解析运动或路径）。 */
  function posOf(e, age, out) {
    if (e.path) { e.path(clamp01(age / e.life), out); return out; }
    const kk = e.k, fk = kk > 1e-4 ? (1 - Math.exp(-kk * age)) / kk : age;
    out.x = e.x + e.vx * fk + 0.5 * e.gx * age * age; out.y = e.y + e.vy * fk + 0.5 * e.gy * age * age;
    return out;
  }
  function writeEl(e, age) {
    const u = clamp01(age / e.life);
    const aa = e.hold > 0 ? Math.floor(age / e.hold) * e.hold : age, ua = clamp01(aa / e.life);
    posOf(e, e.path ? age : aa, PP);
    const x = PP.x, y = PP.y;
    const sz = e.s0 + (e.s1 - e.s0) * (1 - Math.pow(1 - ua, e.sp));
    let rot = e.rot + e.vrot * aa, sx = sz;
    if (e.align || e.stretch) {
      let vx, vy;
      if (e.path) { e.path(Math.min(1, u + 0.02), PP); vx = PP.x - x; vy = PP.y - y; }
      else { const kk = e.k, ek = kk > 1e-4 ? Math.exp(-kk * aa) : 1; vx = e.vx * ek + e.gx * aa; vy = e.vy * ek + e.gy * aa; }
      if (e.align && vx * vx + vy * vy > 1e-6) rot = Math.atan2(vy, vx) + e.rot;
      if (e.stretch && !e.path) sx += Math.hypot(vx, vy) * e.stretch;
    }
    let a = e.a;
    if (e.fi > 0) a *= sstep(0, e.fi, u);
    if (e.fo < 1) a *= 1 - sstep(e.fo, 1, u);
    if (a <= 0.003) return;
    const eu = clamp01((ua - e.es) / Math.max(0.001, 1 - e.es));
    J.x = x; J.y = y; J.sx = sx; J.sy = sz * e.sy; J.rot = rot; J.cell = e.cell; J.row = e.row; J.row2 = e.row2; J.flags = e.flags;
    J.r = e.tr; J.g = e.tg; J.b = e.tb; J.a = a;
    J.ero = e.e1 > e.e0 || e.e0 > 0 ? e.e0 + (e.e1 - e.e0) * Math.pow(eu, e.ep) : 0;
    J.edge = e.edge; J.outline = e.outline; J.core = e.core; J.heatOff = e.heatOff; J.heatK = e.heatK; J.noiseK = e.noiseK; J.add = e.add;
    J.t = age; J.seed = e.seed; J.nScale = e.nScale; J.nScroll = e.nScroll; J.warp = e.warp; J.ringTh = e.ringTh; J.c2 = e.c2; J.lit = e.lit;
    pushJ();
  }
  const PX = new Float32Array(130), PY = new Float32Array(130), PW = new Float32Array(130), GW = new Float32Array(130), CL = new Float32Array(130), NXa = new Float32Array(130), NYa = new Float32Array(130);
  const P0 = { x: 0, y: 0 };
  let sv = 0;
  function vtx(s, x, y, u, v, hw, ero, a, age, len) {
    const o = sv * ST_FL;
    ST[o] = x; ST[o + 1] = y; ST[o + 2] = u; ST[o + 3] = v;
    ST[o + 4] = hw; ST[o + 5] = s.row + RAMP_ROWS * s.row2; ST[o + 6] = s.flags; ST[o + 7] = ero;
    ST[o + 8] = s.tr; ST[o + 9] = s.tg; ST[o + 10] = s.tb; ST[o + 11] = a;
    ST[o + 12] = s.heatOff; ST[o + 13] = s.heatK; ST[o + 14] = s.noiseK; ST[o + 15] = s.add;
    ST[o + 16] = age; ST[o + 17] = s.seed; ST[o + 18] = len; ST[o + 19] = s.scroll;
    sv++;
  }
  function writeStrip(s, age) {
    const u = clamp01(age / s.life);
    let a = s.a;
    if (s.fi > 0) a *= sstep(0, s.fi, u);
    if (s.fo < 1) a *= 1 - sstep(s.fo, 1, u);
    if (a <= 0.003) return;
    const eu = clamp01((u - s.es) / Math.max(0.001, 1 - s.es));
    const ero = s.e1 > s.e0 || s.e0 > 0 ? s.e0 + (s.e1 - s.e0) * Math.pow(eu, s.ep) : 0;
    const n = Math.min(128, s.segs);
    let m = 0;
    for (let i = 0; i <= n; i++) {
      const ss = i / n;
      if (s.path(ss, age, u, P0) === false) continue;
      PX[m] = P0.x; PY[m] = P0.y; PW[m] = Math.max(0, s.width(ss, age, u)); m++;
    }
    if (m < 2) return;
    let len = 0, wmax = 0; CL[0] = 0; for (let i = 1; i < m; i++) { len += Math.hypot(PX[i] - PX[i - 1], PY[i] - PY[i - 1]); CL[i] = len; }
    for (let i = 0; i < m; i++) if (PW[i] > wmax) wmax = PW[i];
    if (len < 1) return;
    if (s.flags & EMIT_MASK) em++;
    // 条带刚长出来（长度不到最大宽度的 3 倍）时按长度收窄：否则几个挤在一起的点、法线乱转，几何折成"蝴蝶结"，第一两帧冒出一团（vfx_edges 查出来的截断边）
    const wk = wmax > 0 ? Math.min(1, len / (3 * wmax)) : 1;
    if (wk < 1) for (let i = 0; i < m; i++) PW[i] *= wk;
    for (let i = 0; i < m; i++) {
      const i0 = i > 0 ? i - 1 : 0, i1 = i < m - 1 ? i + 1 : m - 1;
      const tx = PX[i1] - PX[i0], ty = PY[i1] - PY[i0], l = Math.hypot(tx, ty) || 1;
      NXa[i] = -ty / l; NYa[i] = tx / l;
    }
    // 几何半宽不超过局部曲率半径的 0.85：急弯（压扁的椭圆环两端、小半径弧）内侧不折成"蝴蝶结"（折处会把主体色带到轮廓上）
    for (let i = 0; i < m; i++) {
      let g = PW[i] + STRIP_PAD;
      if (i > 0 && i < m - 1) {
        const ax = PX[i] - PX[i - 1], ay = PY[i] - PY[i - 1], bx = PX[i + 1] - PX[i], by = PY[i + 1] - PY[i];
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        if (la > 1e-4 && lb > 1e-4) {
          const th = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb))));
          if (th > 1e-3) g = Math.min(g, Math.max(1.5, 0.85 * Math.min(la, lb) / th));
        }
      }
      GW[i] = g;
    }
    for (let i = 0; i < m - 1; i++) {
      if (sv + 6 > ST_VMAX) return;
      // 内宽跟着几何收：急弯处几何被曲率上限压窄时，内宽 = 几何半宽 − PAD（片元按 内宽 + PAD 当几何宽算距离，两者不一致会把距离场压扁、抗锯齿宽度暴涨、主体色漏到轮廓上）
      // u 按弧长（不按点序号）：片元用 u × 长度算到端口的像素距离，点距不均时按序号会把端口渐隐算错（vfx_edges 查出的头端漏边）
      const u0 = CL[i] / len, u1 = CL[i + 1] / len, g0 = GW[i], g1 = GW[i + 1], w0 = Math.min(PW[i], g0 - STRIP_PAD), w1 = Math.min(PW[i + 1], g1 - STRIP_PAD);   // 可为负：几何比 PAD 还窄时片元仍按真几何宽算（W = 内宽 + PAD）
      const ax = PX[i] + NXa[i] * g0, ay = PY[i] + NYa[i] * g0, bx = PX[i] - NXa[i] * g0, by = PY[i] - NYa[i] * g0;
      const cx = PX[i + 1] + NXa[i + 1] * g1, cy = PY[i + 1] + NYa[i + 1] * g1, dx = PX[i + 1] - NXa[i + 1] * g1, dy = PY[i + 1] - NYa[i + 1] * g1;
      vtx(s, ax, ay, u0, 1, w0, ero, a, age, len); vtx(s, bx, by, u0, -1, w0, ero, a, age, len); vtx(s, cx, cy, u1, 1, w1, ero, a, age, len);
      vtx(s, cx, cy, u1, 1, w1, ero, a, age, len); vtx(s, bx, by, u0, -1, w0, ero, a, age, len); vtx(s, dx, dy, u1, -1, w1, ero, a, age, len);
    }
  }

  const AP = { x: 0, y: 0 }, AP2 = { x: 0, y: 0 }, AP3 = { x: 0, y: 0 };
  /** 灼烧的世界层部分（灼烧 v2 = 余烬热染，制作人 2026-11-22 选定）：从下半身各处往上飘的余烬片；层数（u.burn，6 封顶）越高越多、飘得越高。
   *  身体本身的"被火光照"在演员着色器里（GLSL_STATUS burnBody / burnFx），剪影外不冒火。 */
  function burnSprites(u, ref, t, qs, cx, cy, hy, s) {
    const st = Math.min(6, u.burn);
    const fy = anchorFn(ref, 'foot', AP3) ? AP3.y : cy + 90 * s;
    const fh = Math.max(60, fy - hy), hs = Math.max(0.6, Math.min(2.2, fh / 200));   // 身高（设计像素）→ 尺寸系数（中型 200 = 1）
    const n = Math.min(12, 3 + Math.round(st * 1.5)), W = fh * 0.22;
    for (let j = 0; j < n; j++) {
      const ph = (t * (0.45 + 0.09 * j) + j * 0.29 + u.seed * 0.013) % 1, sw = Math.sin(t * 1.7 + j * 2.3);
      const x0 = ((((j * 53 + u.seed) % 11) / 10) * 2 - 1) * W;
      J.cell = CELL_OF.ember; J.x = cx + x0 + sw * 7 * s; J.y = fy - fh * 0.08 - ph * fh * (0.45 + 0.05 * st); J.sx = J.sy = (4.4 + 2.8 * (1 - ph)) * s * Math.min(1.5, hs); J.rot = t * 3 + j;
      J.row = J.row2 = R.ember; J.flags = F.CEL3; J.a = Math.sin(Math.PI * ph) * qs; J.outline = 0.8; J.core = 0; J.add = 0.15; J.t = t; J.seed = j * 0.21;
      pushJ();
    }
  }
  /** 灼烧 v3 常驻：守住 B 方案"剪影外不冒火"，世界层做三档尺寸 + 湍流加速上窜火星 + 火苗星点（tear）；冰火共存时收束到中轴上升通道并在交界冒出 1–2 缕微白汽。 */
  function burnSprites3(u, ref, t, qs, cx, cy, hy, s) {
    const st = Math.min(6, u.burn | 0);
    if (!st) return;
    const fy0 = anchorFn(ref, 'foot', AP3) ? AP3.y : cy + 90 * s;
    const fy = Math.min(fy0, cy + 0.92 * Math.max(22 * s, cy - hy));
    const fh = Math.max(60, fy0 - hy), hs = Math.max(0.6, Math.min(2.2, fh / 200)), bodyH = Math.max(54 * s, fy - hy);
    const hasIce = (u.frost > 0 || u.frozen > 0);
    const n = Math.min(12, 3 + Math.round(st * 1.5));
    const nSteam = hasIce ? (st >= 4 ? 2 : 1) : 0;
    const nFire = Math.max(1, n - nSteam);
    const W = fh * (hasIce ? 0.13 : 0.22);
    for (let j = 0; j < n; j++) {
      if (j >= nFire) {
        const k = j - nFire;
        const ph = (t * 0.36 + k * 0.47 + u.seed * 0.011) % 1;
        const sx0 = ((k % 2 ? 1 : -1) * 0.06 + (((u.seed % 7) - 3) * 0.01)) * fh;
        const sw = Math.sin(t * 1.5 + k * 2.6 + ph * 3.1) * 6 * s;
        J.cell = CELL_OF.puff0 + (k % 2);
        J.x = cx + sx0 + sw;
        J.y = cy + bodyH * 0.08 - ph * bodyH * 0.68;
        J.sx = J.sy = (7.2 + 7.5 * ph) * s * Math.min(1.4, hs);
        J.rot = t * 0.5 + k * 1.4;
        J.row = J.row2 = R.smoke; J.flags = F3.FLOW; J.heatOff = 0.22; J.noiseK = 0.22;
        J.a = Math.sin(Math.PI * ph) * 0.42 * qs; J.outline = 0; J.core = 0; J.add = 0.04; J.t = t; J.seed = (k * 0.37) % 1;
        pushJ();
        resetJ();
        continue;
      }
      const ph = (t * (0.42 + 0.08 * (j % 5)) + j * 0.27 + u.seed * 0.013) % 1;
      const rise = ph * ph * 0.36 + ph * 0.64;
      const sw = (Math.sin(t * 2.1 + j * 2.3 + ph * 4.2) + 0.45 * Math.cos(t * 3.4 - j * 1.7)) * (6 + 5 * ph) * s;
      const x0 = ((((j * 53 + u.seed) % 11) / 10) * 2 - 1) * W;
      J.x = cx + x0 + sw;
      J.y = fy - bodyH * (u.frozen ? 0.16 : 0.08) - rise * bodyH * (0.54 + 0.06 * st);
      if (st >= 2 && j % 4 === 0) {
        const sz = (7.4 + 3.2 * (1 - ph)) * s * Math.min(1.5, hs);
        J.cell = CELL_OF.tear; J.sx = sz; J.sy = sz * 0.56;
        J.rot = -Math.PI / 2 + Math.cos(t * 2.1 + j * 2.3 + ph * 4.2) * 0.28;
        J.row = J.row2 = R.fire; J.flags = F3.FLOW | F3.RIM; J.heatOff = 0.18; J.outline = 0.85; J.core = 0.9; J.add = 0.20;
      } else {
        const cls = j % 3 === 0 ? 1.34 : j % 2 === 0 ? 0.96 : 0.66;
        J.cell = CELL_OF.ember;
        J.sx = J.sy = (4.4 + 2.6 * (1 - ph)) * cls * s * Math.min(1.5, hs);
        J.rot = t * 2.8 + j;
        J.row = J.row2 = j % 3 === 0 ? R.fire : R.ember;
        J.flags = F3.FLOW | F3.RIM; J.heatOff = j % 3 === 0 ? 0.12 : 0.02;
        J.outline = 0.75; J.core = j % 3 === 0 ? 0.5 : 0; J.add = 0.16;
      }
      J.a = Math.sin(Math.PI * ph) * qs; J.noiseK = 0.15; J.t = t; J.seed = (j * 0.21) % 1;
      pushJ();
      resetJ();
    }
  }
  /** 易伤的世界层部分（易伤 v2，战斗视觉岗 2026-11-22）：脚下一道水平的冷紫细环，环前半圈立着 n 枚紫色碎晶 = 层数（u.vuln，5 封顶）。
   *  身上只有上半身外缘一线冷紫光（演员着色器），不再画整身裂纹噪点。和灼烧分开：灼烧暖色、从下往上；易伤冷紫、从上往下、碎晶在地上。 */
  function vulnSprites(u, ref, t, qs, s, hy) {
    if (!anchorFn(ref, 'foot', AP2)) return;
    const fh = Math.max(60, AP2.y - hy), hs = Math.max(0.7, Math.min(1.8, fh / 200));   // 环和碎晶随体型（身高）放大，首领不至于脚下一个小圈
    const n = Math.min(5, Math.max(1, u.vuln | 0)), RX = 60 * s * hs, RY = 17 * s * hs;
    // 三枚占满前侧扇区；更多碎晶在同一段弧上均分，避免两端绕到脚后。
    const angleStep = Math.PI * 0.84 / Math.max(2, n - 1);
    J.cell = CELL_OF.brushRing; J.x = AP2.x; J.y = AP2.y; J.sx = 64 * s * hs; J.sy = 19 * s * hs; J.rot = 0;   // 不转：压扁的环一转就立起来成一道竖弧（旧版 rot = t·0.4 的毛病）
    J.row = J.row2 = R.vuln; J.flags = F.CEL3; J.a = (0.75 + 0.15 * Math.sin(t * 2.6)) * qs; J.outline = 1.2; J.core = 0; J.add = 0.1; J.t = t; J.seed = 0.7;
    pushJ();
    for (let j = 0; j < n; j++) {
      const an = Math.PI / 2 + (j - (n - 1) / 2) * angleStep;
      const bob = 1.5 * s * Math.sin(t * 2.2 + j * 1.3);
      J.cell = CELL_OF.thorn; J.x = AP2.x + Math.cos(an) * RX; J.y = AP2.y + Math.sin(an) * RY - 8 * s * hs + bob; J.sx = J.sy = 14 * s * hs; J.rot = -Math.PI / 2;   // 立着的紫晶刺
      J.row = J.row2 = R.vuln; J.flags = F.CEL3; J.a = qs; J.outline = 1.2; J.core = 0.8; J.add = 0.12; J.t = t; J.seed = (j * 0.23) % 1;
      pushJ();
    }
  }
  /* —— 凛的冰系状态（特效美术 2026-11-23；规范 v2 §7）：都只在世界层画几枚小精灵，不改演员着色器、不罩脸。
   *    和灼烧 B（暖橙红、从脚往上爬、余烬上飘）/ 易伤（冷紫、脚下地环 + 立着的碎晶）分开：冰是冷白冰蓝、贴在身上不动、只轻轻闪。 —— */
  /** 冻伤：身上几处局部霜斑（六角霜晶贴在胸口两侧、腰、胯，以胸口挂点为中心按体型摆，漂浮的敌人也贴在身上；头部不放）；
   *  层数 1 / 2–3 / 4–5 / 6–7 / 8+ → 1–5 处，层数 ≥ 4 时每处旁边多一粒小霜晶。主晶用 R.ice（深描边，浅色身体上也读得出），小晶 R.iceLt。 */
  const FROST_SPOTS = [[0.17, -0.1, 1], [-0.19, -0.13, 0.9], [-0.16, 0.06, 0.85], [0.2, 0.08, 0.8], [0.0, -0.18, 0.75]];   // (横向 × 身高, 胸口往下 × 身高, 尺寸)：肩、胸两侧，避开胸口正下方（世界层星痕小标在那里）
  function frostSprites(u, t, qs, s, cx, cy, hy, fy) {
    const fh = Math.max(60, fy - hy), hs = Math.max(0.7, Math.min(1.8, fh / 200));
    const n = Math.min(5, 1 + (u.frost >> 1)), k0 = (15 + 1.1 * Math.min(8, u.frost)) * s * hs;
    for (let j = 0; j < n; j++) {
      const sp = FROST_SPOTS[j], x = cx + sp[0] * fh, y = cy + sp[1] * fh;
      J.cell = CELL_OF.frost; J.x = x; J.y = y; J.sx = J.sy = k0 * sp[2]; J.rot = j * 0.7 + 0.2;
      J.row = J.row2 = R.ice; J.flags = F.CEL3; J.a = (0.9 + 0.1 * Math.sin(t * 1.9 + j * 1.7)) * qs; J.outline = 1.3; J.core = 0.6; J.add = 0.06; J.t = t; J.seed = (j * 0.19) % 1;
      pushJ();
      if (u.frost >= 4) {   // 霜斑旁边一粒小霜晶：读成"一小片结霜"，不是一颗星
        J.x = x + (j % 2 ? -1 : 1) * k0 * 0.75; J.y = y + k0 * 0.45; J.sx = J.sy = k0 * sp[2] * 0.5; J.rot += 0.5; J.row = J.row2 = R.iceLt; J.seed = (j * 0.31 + 0.5) % 1;
        pushJ();
      }
    }
  }
  /** 冻结：半透明冰壳——脚下一圈 6 根立起的冰棱把身体下半截封住：身后 3 根画在演员之下、高过腰；身前 3 根压低、半透明（不遮挡模型、不进头部）
   *  + 脚下一道淡冰裂纹。冰棱四边形按棱的细长比压扁（sy = 0.75 sx），常驻每帧的填充量控制在灼烧余烬同一量级（集显 A/B 见审核报告修复记录）。
   *  layer 0 = 身后 + 地面，1 = 身前。 */
  function frozenSprites(u, ref, t, qs, s, cx, cy, hy, fy0, layer) {
    // 冰壳的"地面"= 身体下沿：站着的敌人就是脚底；漂浮的敌人（脚底挂点在地面影子上）取胸口往下再走一个"头到胸"的距离，冰壳包住身体而不是长在空地上
    const fy = Math.min(fy0, cy + 0.9 * Math.max(20 * s, cy - hy));
    const fh = Math.max(60, fy0 - hy), hs = Math.max(0.7, Math.min(1.8, fh / 200)), bodyH = Math.max(50 * s, fy - hy), RX = Math.max(40 * s, bodyH * 0.27), RY = 13 * s * hs;
    if (layer === 0) {
      J.cell = CELL_OF.crack; J.x = cx; J.y = fy; J.sx = 48 * s * hs; J.sy = 15 * s * hs; J.rot = 0.4;
      J.row = J.row2 = R.iceLt; J.flags = F.CEL3; J.a = 0.7 * qs; J.outline = 0.9; J.core = 0; J.add = 0.05; J.t = t; J.seed = 0.83;
      pushJ();
    }
    for (let j = 0; j < 6; j++) {
      const an = (j / 6) * TAU + 0.2, ey = Math.sin(an), back = ey < 0;
      if ((layer === 0) !== back) continue;
      const ex = Math.cos(an), h = bodyH * (back ? 0.36 + 0.05 * (j % 2) : 0.22 + 0.03 * (j % 2));
      J.cell = CELL_OF.icicle; J.sx = h * 0.6; J.sy = J.sx * 0.62; J.rot = -Math.PI / 2 + ex * 0.32;
      J.x = cx + ex * RX + Math.cos(J.rot) * J.sx * 0.55; J.y = fy + ey * RY + Math.sin(J.rot) * J.sx * 0.55 + 2 * s;
      J.row = J.row2 = R.ice; J.flags = F.CEL3; J.a = (back ? 0.58 : 0.38) * (0.94 + 0.06 * Math.sin(t * 1.3 + j)) * qs; J.outline = 1.4; J.core = 0.4; J.add = 0.05; J.t = t; J.seed = (j * 0.13) % 1;
      pushJ();
    }
  }
  /** v3 冻伤常驻：配合演员着色器自下而上结晶寒霜（iceBody / iceFx），世界层做三层清晰递进、绝不贴胸口大号雪花贴纸——
   *  layer 0（脚底 + 身后）：脚下冷霜地晕 + 细冰裂（随层数加重）；层数 ≥ 4 时两侧背后萌出切面冰晶簇（清晰预告快要冻结）；
   *  layer 1（身前外侧）：外侧轮廓边生出 2 枚（≥6 层 3 枚）清晰锐利的切面霜晶（深冰描边，亮底清晰可读）+ 2–6 粒细碎六角雪屑沿两侧缓缓下沉。 */
  function frostSprites3(u, ref, t, qs, s, cx, cy, hy, fy0, layer) {
    const fy = Math.min(fy0, cy + 0.92 * Math.max(22 * s, cy - hy));
    const fh = Math.max(60, fy0 - hy), hs = Math.max(0.7, Math.min(1.8, fh / 200)), bodyH = Math.max(54 * s, fy - hy);
    const RX = Math.max(40 * s, bodyH * 0.38), st = Math.min(8, u.frost | 0), k = Math.min(1, st / 6);
    if (layer === 0) {
      if (!u.frozen) {
        J.cell = ANALYTIC3.glow; J.x = cx; J.y = fy - 2 * s; J.sx = RX * (1.28 + 0.28 * k); J.sy = 14 * s * hs; J.rot = 0;
        J.row = J.row2 = R.ice; J.flags = 0; J.a = (0.20 + 0.16 * k) * qs; J.outline = 0; J.core = 0; J.heatOff = -0.22; J.add = 0; J.t = t; J.seed = 0.2;
        pushJ();
        resetJ();
        J.cell = CELL_OF.crack; J.x = cx; J.y = fy - 1 * s; J.sx = RX * (1.02 + 0.34 * k); J.sy = 13 * s * hs; J.rot = 0.35;
        J.row = J.row2 = R.ice; J.flags = F3.FLOW | F3.RIM; J.heatOff = -0.10; J.noiseK = 0.06; J.a = (0.42 + 0.28 * k) * qs; J.outline = 1.0; J.core = 0; J.add = 0.04; J.t = t; J.seed = 0.41;
        pushJ();
        resetJ();
      }
      if (st >= 4 && !u.frozen) {   // ≥ 4 层（逼近冻结线）：身体两侧脚边长出两枚带切面的预告冰晶，越靠近 6 层越高
        const bh = bodyH * (0.26 + 0.12 * Math.min(1, (st - 3) / 3));
        for (let j = 0; j < 2; j++) {
          const sg = j ? 1 : -1;
          J.cell = ANALYTIC3.iceCrystal; J.sy = bh; J.sx = bh * 0.58; J.rot = sg * (0.38 + 0.04 * j);
          J.x = cx + sg * RX * 0.94; J.y = fy - 4 * s - J.sy * 0.62;
          J.row = J.row2 = R.ice; J.flags = F3.FLOW | F3.RIM; J.heatOff = -0.12; J.heatK = 1.08; J.noiseK = 0.06; J.a = 0.84 * (0.94 + 0.06 * Math.sin(t * 1.7 + j * 2)) * qs; J.outline = 1.4; J.core = 0.4; J.add = 0.03; J.t = t; J.seed = j ? 0.72 : 0.18;
          pushJ();
        }
        resetJ();
      }
      return;
    }
    // layer === 1：外侧轮廓切面霜晶（1 层 1 枚，2–5 层 2 枚，6+ 层 3 枚；深冰描边 + 亮切面，在亮底上也一眼读出"结霜"）
    const nEdge = st >= 6 ? 3 : st >= 2 ? 2 : 1;
    const edges = [
      [ 1, 0.96, 0.08, 0.52, 1.00, 0.24],
      [-1, 0.96, 0.16, -0.58, 0.90, 0.63],
      [-1, 0.78, -0.06, -0.40, 0.78, 0.37],
    ];
    for (let j = 0; j < nEdge; j++) {
      const e = edges[j], eh = (16 + 1.5 * Math.min(6, st)) * s * hs * e[4];
      J.cell = ANALYTIC3.iceCrystal; J.sy = eh; J.sx = eh * 0.60; J.rot = e[3];
      J.x = cx + e[0] * RX * e[1]; J.y = cy + bodyH * e[2];
      J.row = J.row2 = R.ice; J.flags = F3.FLOW | F3.RIM; J.heatOff = -0.10; J.heatK = 1.08; J.noiseK = 0.06; J.a = 0.88 * (0.92 + 0.08 * Math.sin(t * 2.1 + j * 2.4)) * qs; J.outline = 1.4; J.core = 0.4; J.add = 0.04; J.t = t; J.seed = e[5];
      pushJ();
    }
    resetJ();
    // 细碎六角雪屑沿身体外侧缓缓下沉（6–9 px，清晰精致、避开胸口星痕牌与脸部）
    const nMote = Math.min(6, 2 + Math.floor(st * 0.65));
    const yTop = Math.max(hy + bodyH * 0.30, cy - bodyH * 0.18), ySpan = Math.max(24 * s, fy - 8 * s - yTop);
    for (let j = 0; j < nMote; j++) {
      const ph = (t * (0.28 + 0.05 * (j % 3)) + j * 0.37 + u.seed * 0.017) % 1;
      const sg = (j % 2 ? 1 : -1), lane = 0.74 + 0.36 * ((j * 37 + u.seed) % 11) / 10;
      const sw = Math.sin(t * 1.4 + j * 2.1) * 5 * s;
      J.cell = CELL_OF.frost; J.x = cx + sg * RX * lane + sw; J.y = yTop + ph * ySpan;
      J.sx = J.sy = (5.8 + 2.8 * (1 - ph * 0.4) * (j % 3 === 0 ? 1.18 : 0.88)) * s * Math.min(1.4, hs);
      J.rot = t * 0.45 * sg + j * 1.1;
      J.row = J.row2 = j % 2 ? R.ice : R.iceLt; J.flags = F3.FLOW | F3.RIM; J.heatOff = j % 2 ? -0.10 : 0.06; J.heatK = 1.08; J.noiseK = 0.06;
      J.a = Math.sin(Math.PI * ph) * 0.92 * qs; J.outline = 1.15; J.core = 0.35; J.add = 0.04; J.t = t; J.seed = (j * 0.19) % 1;
      pushJ();
    }
    resetJ();
  }
  /** v3 冻结常驻：立体的二次元多面冰封棱罩——
   *  layer 0（演员之下）：冰地板冷晕 + 地面放射冰裂 + 身后 3 根外展高耸的切面冰晶簇（宽身怪物左右也能张开霸气冰冠剪影，且零遮挡角色）；
   *  layer 1（演员之上）：1 块锐利尖冠的多面通透冰封棱罩（iceBlock，平底严格贴地、R.ice 切面对比清晰 + 双斜向折光高光）+ 前方两侧 2 枚斜插锁地冰晶楔 + 2 粒缓缓飘落的冷晶微尘。 */
  function frozenSprites3(u, ref, t, qs, s, cx, cy, hy, fy0, layer) {
    const fy = Math.min(fy0, cy + 0.92 * Math.max(22 * s, cy - hy));
    const fh = Math.max(60, fy0 - hy), hs = Math.max(0.7, Math.min(1.8, fh / 200)), bodyH = Math.max(54 * s, fy - hy);
    const RX = Math.max(42 * s, bodyH * 0.40);
    if (layer === 0) {
      J.cell = ANALYTIC3.glow; J.x = cx; J.y = fy - 2 * s; J.sx = RX * 1.72; J.sy = 16 * s * hs; J.rot = 0;
      J.row = J.row2 = R.ice; J.flags = 0; J.a = 0.30 * qs; J.outline = 0; J.core = 0; J.heatOff = -0.22; J.add = 0; J.t = t; J.seed = 0.11;
      pushJ();
      resetJ();
      J.cell = CELL_OF.crack; J.x = cx; J.y = fy - 1 * s; J.sx = RX * 1.56; J.sy = 16 * s * hs; J.rot = 0.24;
      J.row = J.row2 = R.ice; J.flags = F3.FLOW | F3.RIM; J.heatOff = -0.06; J.noiseK = 0.06; J.a = 0.78 * qs; J.outline = 1.1; J.core = 0; J.add = 0.04; J.t = t; J.seed = 0.83;
      pushJ();
      resetJ();
      // 身后 3 根外展切面冰晶簇（左右大斜展包住宽体型两侧 + 偏中后顶尖，平底严格锚在 fy − 5s 之上）
      const backs = [
        [-0.86, 0.56, 0.56, -0.34, 0.21],
        [ 0.22, 0.66, 0.54,  0.10, 0.64],
        [ 0.88, 0.52, 0.56,  0.36, 0.38],
      ];
      for (let j = 0; j < backs.length; j++) {
        const b = backs[j], sh = bodyH * b[1];
        J.cell = ANALYTIC3.iceCrystal; J.sy = sh; J.sx = sh * b[2]; J.rot = b[3];
        J.x = cx + b[0] * RX; J.y = fy - 5 * s - sh * 0.66;
        J.row = J.row2 = R.ice; J.flags = F3.FLOW | F3.RIM; J.heatOff = -0.10; J.heatK = 1.08; J.noiseK = 0.06;
        J.a = 0.86 * (0.95 + 0.05 * Math.sin(t * 1.2 + j * 1.9)) * qs; J.outline = 1.6; J.core = 0.45; J.add = 0.04; J.t = t; J.seed = b[4];
        pushJ();
      }
      resetJ();
      return;
    }
    // layer === 1：半透明多面冰封棱罩（尖冠不对称晶体，R.ice 切面明暗分明，底部齐平于 fy，脸部清晰可见）
    const bh = bodyH * 0.52;
    J.cell = ANALYTIC3.iceBlock; J.sx = Math.max(50 * s, RX * 1.38); J.sy = bh; J.rot = 0;
    J.x = cx; J.y = fy - 2 * s - bh * 0.66;
    J.row = J.row2 = R.ice; J.flags = F3.FLOW | F3.RIM; J.heatOff = -0.06; J.heatK = 1.08; J.noiseK = 0.06;
    J.a = 0.40 * (0.94 + 0.06 * Math.sin(t * 1.1)) * qs; J.outline = 1.6; J.core = 0.35; J.add = 0.16; J.t = t; J.seed = 0.27;
    pushJ();
    resetJ();
    // 身前两侧 2 枚低位锁地冰晶楔（把冰封罩牢牢钉在冰面上）
    for (let j = 0; j < 2; j++) {
      const sg = j ? 1 : -1, wh = bodyH * (j ? 0.28 : 0.32);
      J.cell = ANALYTIC3.iceCrystal; J.sy = wh; J.sx = wh * 0.58; J.rot = sg * 0.36;
      J.x = cx + sg * RX * 0.84; J.y = fy - 4 * s - wh * 0.66;
      J.row = J.row2 = R.ice; J.flags = F3.FLOW | F3.RIM; J.heatOff = -0.08; J.heatK = 1.08; J.noiseK = 0.06;
      J.a = 0.48 * (0.94 + 0.06 * Math.sin(t * 1.4 + j * 2.2)) * qs; J.outline = 1.4; J.core = 0.4; J.add = 0.06; J.t = t; J.seed = j ? 0.78 : 0.14;
      pushJ();
    }
    resetJ();
    // 冰封外侧 2 粒缓缓飘落的细冰晶星尘
    const yTop = Math.max(hy + bodyH * 0.25, cy - bodyH * 0.22), ySpan = Math.max(24 * s, fy - 12 * s - yTop);
    for (let j = 0; j < 2; j++) {
      const sg = j ? 1 : -1, ph = (t * 0.22 + j * 0.5 + u.seed * 0.013) % 1;
      J.cell = CELL_OF.frost; J.x = cx + sg * RX * 1.08 + Math.sin(t * 1.1 + j * 3) * 4 * s; J.y = yTop + ph * ySpan;
      J.sx = J.sy = (5.4 + 2.0 * (1 - ph)) * s * Math.min(1.4, hs); J.rot = t * 0.35 * sg + j;
      J.row = J.row2 = R.iceLt; J.flags = F3.FLOW | F3.RIM; J.heatOff = 0.08; J.noiseK = 0.06;
      J.a = Math.sin(Math.PI * ph) * 0.48 * qs; J.outline = 0.95; J.core = 0.35; J.add = 0.05; J.t = t; J.seed = 0.33 + j * 0.4;
      pushJ();
    }
    resetJ();
  }
  /** 霜铠（玩家）：身前几片悬着的冰片（立着的冰棱张成小扇），层数 1–2 / 3–4 / 5+ → 1 / 2 / 3 片；在格挡六角框外侧、胸口以下，不挡脸。 */
  function armorSprites(u, t, qs, s, cx, cy, face) {
    const n = Math.min(3, (u.armor + 1) >> 1), bx = cx + face * 70 * s, by = cy + 30 * s;
    for (let j = 0; j < n; j++) {
      const off = j - (n - 1) / 2, bob = 2.5 * s * Math.sin(t * 1.6 + j * 2.1);
      J.cell = CELL_OF.icicle; J.sx = J.sy = (22 - 3 * Math.abs(off)) * s; J.rot = -Math.PI / 2 + face * off * 0.42;
      J.x = bx - face * Math.abs(off) * 7 * s + face * off * 15 * s; J.y = by + Math.abs(off) * 6 * s + bob;
      J.row = J.row2 = R.plate; J.flags = F.CEL3; J.a = 0.9 * qs; J.outline = 1.4; J.core = 0.7; J.add = 0.08; J.t = t; J.seed = (j * 0.29) % 1;
      pushJ();
    }
  }
  /** 常驻附着的世界层部分（A 风格）：星痕 = 环绕的识别色星芒；虚弱 = 头顶落下的灰蓝尘团；灼烧 = 往上飘的余烬屑；格挡 = 身前一面六角框；易伤 = 脚下一道紫色裂环。 */
  function packStatus(layer) {
    if (!anchorFn || !(units.size || charges.size) || !(tagMask & TAG.core)) return;
    const t = T.statusT, qs = Q.status;
    if (charges.size) packCharge(layer, t, qs);
    for (const [ref, u] of units) {
      if (!anchorFn(ref, 'chest', AP)) continue;
      const s = scaleFn ? scaleFn(ref) || 1 : 1;
      const hasHead = anchorFn(ref, 'head', AP2);
      const cx = AP.x, cy = AP.y, hy = hasHead ? AP2.y : cy - 90 * s;
      resetJ();
      if (layer === 1) {
        const R0 = 46 * s;
        for (let c = 0; c < 2; c++) {
          const n = Math.min(5, c ? u.p2 : u.p1);
          if (!n) continue;
          for (let j = 0; j < n; j++) {
            const an = t * (c ? -0.9 : 0.9) + (j / Math.max(1, n)) * TAU + c * 0.6 + u.seed;
            const ex = Math.cos(an), ey = Math.sin(an), back = ey < 0 ? 0.6 : 1;
            J.cell = CELL_OF.glint; J.x = cx + ex * R0; J.y = cy - 6 * s + ey * R0 * 0.32; J.sx = J.sy = (17 + 2 * Math.sin(t * 3 + j)) * s; J.rot = 0;
            J.row = J.row2 = c ? R.p2 : R.p1; J.flags = F.CEL3; J.a = back * qs; J.outline = 1.6; J.core = 1.4; J.add = 0; J.t = t; J.seed = ((u.seed + j) * 0.13) % 1;
            pushJ();
          }
        }
        if (u.weak > 0) {
          for (let j = 0; j < 3; j++) {
            const ph = (t * 0.45 + j / 3 + u.seed * 0.01) % 1;
            J.cell = CELL_OF.puff0 + (j % 2); J.x = cx + (j - 1) * 22 * s + Math.sin(t * 1.3 + j) * 4; J.y = hy + 10 * s + ph * 70 * s; J.sx = J.sy = 8 * s; J.rot = j;
            J.row = J.row2 = R.weak; J.flags = F.CEL2; J.a = 0.9 * Math.sin(Math.PI * ph) * qs; J.outline = 1; J.core = 0; J.add = 0; J.t = t; J.seed = j * 0.3;
            pushJ();
          }
        }
        if (u.burn > 0) { if (look === 'v3') burnSprites3(u, ref, t, qs, cx, cy, hy, s); else burnSprites(u, ref, t, qs, cx, cy, hy, s); }
        if (u.ward > 0) {
          // 星障外壳（v1.8）：腰间一圈压扁的星门紫六角片绕着转，片数 = 星障 %（满 8 片），后半圈淡；只在身体中段，不盖头顶的意图牌 / 星位盘
          const n = Math.max(1, Math.round(8 * u.ward / 100)), RX = 98 * s, RY = 30 * s;
          for (let j = 0; j < n; j++) {
            const an = t * 0.5 + (j / 8) * TAU + u.seed, ex = Math.cos(an), ey = Math.sin(an), back = ey < 0 ? 0.35 : 0.8;
            J.cell = CELL_OF.hex; J.x = cx + ex * RX; J.y = cy + 14 * s + ey * RY; J.sx = 13 * s; J.sy = 17 * s; J.rot = 0;
            J.row = J.row2 = R.foeVoid; J.flags = F.CEL3; J.a = back * (0.85 + 0.15 * Math.sin(t * 2 + j)) * qs; J.outline = 1.3; J.core = 0; J.add = 0.08; J.t = t; J.seed = (j * 0.17) % 1;
            pushJ();
          }
        }
        if (u.dazed > 0) {
          // 失衡（v1.8）：头顶下方一圈三颗小星芒打转（经典"眼冒金星"，不用金色，用月白）
          for (let j = 0; j < 3; j++) {
            const an = t * 3.2 + (j / 3) * TAU;
            J.cell = CELL_OF.glint; J.x = cx + Math.cos(an) * 34 * s; J.y = hy + 26 * s + Math.sin(an) * 9 * s; J.sx = J.sy = 11 * s; J.rot = t * 2;
            J.row = J.row2 = R.moon; J.flags = F.CEL3; J.a = (Math.sin(an) < 0 ? 0.55 : 1) * qs; J.outline = 1.4; J.core = 1.2; J.add = 0; J.t = t; J.seed = j * 0.3;
            pushJ();
          }
        }
        if (u.block > 0) {
          J.cell = CELL_OF.hex; J.x = cx + 34 * s * (ref === 'p1' || ref === 'p2' ? 1 : -1); J.y = cy; J.sx = 40 * s; J.sy = 56 * s; J.rot = 0;
          J.row = J.row2 = R.block; J.flags = F.CEL3; J.a = (0.55 + 0.1 * Math.sin(t * 2.2)) * qs; J.outline = 1.4; J.core = 0; J.add = 0.1; J.t = t; J.seed = 0.4;
          pushJ();
        }
        if (u.frost > 0 || u.frozen > 0) {
          const fy = anchorFn(ref, 'foot', AP3) ? AP3.y : cy + 90 * s;
          if (look === 'v3') {
            if (u.frozen > 0) frozenSprites3(u, ref, t, qs, s, cx, cy, hy, fy, 1);
            if (u.frost > 0) frostSprites3(u, ref, t, qs, s, cx, cy, hy, fy, 1);
          } else {
            if (u.frozen > 0) frozenSprites(u, ref, t, qs, s, cx, cy, hy, fy, 1);
            if (u.frost > 0) frostSprites(u, t, qs, s, cx, cy, hy, fy);
          }
        }
        if (u.armor > 0) armorSprites(u, t, qs, s, cx, cy, ref === 'p1' || ref === 'p2' ? 1 : -1);
      } else {
        if (u.vuln > 0) vulnSprites(u, ref, t, qs, s, hy);
        if (u.frozen > 0 || (look === 'v3' && u.frost > 0)) {
          const fy = anchorFn(ref, 'foot', AP3) ? AP3.y : cy + 90 * s;
          if (look === 'v3') {
            if (u.frozen > 0) frozenSprites3(u, ref, t, qs, s, cx, cy, hy, fy, 0);
            if (u.frost > 0) frostSprites3(u, ref, t, qs, s, cx, cy, hy, fy, 0);
          } else if (u.frozen > 0) {
            frozenSprites(u, ref, t, qs, s, cx, cy, hy, fy, 0);
          }
        }
      }
    }
  }

  function pack() {
    w = 0; em = 0;
    const bounds = [0, 0, 0];
    for (let L = 0; L < 3; L++) {
      for (let i = 0; i < act.length; i++) {
        const e = act[i];
        if (e.layer !== L || !(e.tag & tagMask)) continue;
        const age = T.t - e.born - e.delay;
        if (age < 0) continue;
        writeEl(e, age);
      }
      if (L === 0) packStatus(0);
      if (L === 2) packStatus(1);
      bounds[L] = w;
    }
    pk.nUnder = bounds[0]; pk.nLow = bounds[1] - bounds[0]; pk.nHigh = bounds[2] - bounds[1];
    pk.under = pk.nUnder; pk.over = pk.nLow + pk.nHigh;
    sv = 0;
    for (let pass = 0; pass < 2; pass++) {        // 先 under（演员之下：身后的光柱、地面环）再 over
      for (let i = 0; i < strips.length; i++) {
        const s = strips[i];
        if (s.under !== (pass === 0) || !(s.tagBit & tagMask)) continue;
        const age = T.t - s.born - s.delay;
        if (age < 0) continue;
        writeStrip(s, age);
      }
      if (pass === 0) pk.nStripU = sv;
    }
    pk.nStrip = sv - pk.nStripU;
    let nd = 0;
    // 冲击帧那 3 帧不画扭曲：整屏已经压暗换色，扭曲看不出来，省一次场景拷贝 + 扭曲绘制（集显稀有峰值帧 −0.1–0.2 ms）
    const impOn = !!(impact && Q.dist && !reduceFlash && (tagMask & TAG.post) && T.t - impact.born - impact.delay >= 0);
    if (Q.dist && !impOn && (tagMask & TAG.shock)) for (const d of dists) {
      const age = T.t - d.born - d.delay;
      if (age < 0 || nd >= DS_MAX - 1) continue;
      const u = clamp01(age / d.life), o = nd * DS_FL;
      const r = d.r0 + (d.r1 - d.r0) * (1 - Math.pow(1 - u, 2.2));
      DS[o] = d.x; DS[o + 1] = d.y; DS[o + 2] = r; DS[o + 3] = d.kind === 'haze' ? 1 : 0;
      DS[o + 4] = d.strength * (d.kind === 'haze' ? 1 : (1 - u)); DS[o + 5] = d.w; DS[o + 6] = age; DS[o + 7] = d.a * (1 - sstep(0.7, 1, u)) * sstep(0, 0.08, u);
      DS[o + 8] = 0; DS[o + 9] = 0; DS[o + 10] = 0; DS[o + 11] = d.sy;
      nd++;
    }
    pk.nDist = nd; pk.nImpact = 0; pk.nEmit = em;
    if (impOn) {
      const age = T.t - impact.born - impact.delay;
      if (age >= 0) {
        const f = age < 0.017 ? 0.55 : age < 0.034 ? 1 : 0.45;   // 入 1 帧（55%）→ 峰 1 帧 → 出 1 帧（45%）
        const o = nd * DS_FL;
        DS[o] = impact.x; DS[o + 1] = impact.y; DS[o + 2] = 0; DS[o + 3] = 2;
        DS[o + 4] = 0; DS[o + 5] = 0; DS[o + 6] = age; DS[o + 7] = impact.a * f;
        DS[o + 8] = impact.row; DS[o + 9] = impact.row2; DS[o + 10] = impact.th; DS[o + 11] = 1;
        pk.nImpact = 1;
      }
    }
    return pk;
  }

  function clear() {
    for (const e of act) { e.alive = false; e.path = null; }
    act.length = 0; strips.length = 0; dists.length = 0; impact = null; emitters.length = 0; GLIVE.fill(0);
    for (const k in SCR) SCR[k] = null;
    T.slowLeft = 0; T.freezeLeft = 0;
    stepScreen(0);
    warped();   // 清场：演员等跟着导演时钟的也复原
  }
  function busy() { return act.length > 0 || strips.length > 0 || dists.length > 0 || !!impact || emitters.length > 0 || screenOut.active || T.freezeLeft > 0 || rimLive > 0; }

  let reporter = null;
  function report(e) { if (reporter) reporter(e); else if (typeof console !== 'undefined') console.error(e); }

  /* —— 图集：分片生成（浏览器空闲时一形一片），GL 要用时没生成完就同步补完 —— */
  let atlasJob = null, noiseData = null;
  function makeCanvas(w2, h2) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w2, h2);
    const c = document.createElement('canvas'); c.width = w2; c.height = h2; return c;
  }
  function canCanvas() { return typeof OffscreenCanvas !== 'undefined' || (typeof document !== 'undefined' && !!document.createElement); }
  let atlasCb = null;
  function prepareAtlas() {
    if (atlasJob || !canCanvas()) return;
    try { atlasJob = makeAtlasJob(makeCanvas); } catch (e) { report(e); return; }
    const ric = typeof requestIdleCallback === 'function' ? requestIdleCallback : (fn) => setTimeout(() => fn({ timeRemaining: () => 8 }), 40);
    // 生成完通知一次（onAtlasReady）：只有常驻附着、还没出过招时，GL 要等图集就绪才上传——省电 / 静止时舞台不会自己再画，余烬 / 星芒 / 碎晶会一直是空的，要请舞台补画一帧（性能坑 108）
    const slice = (dl) => { try { do { if (!atlasJob.step()) { if (atlasCb) atlasCb(); return; } } while (dl.timeRemaining() > 6); } catch (e) { report(e); return; } ric(slice); };
    ric(slice);
  }
  if (o.prepare !== false) prepareAtlas();

  return {
    K, F, R, TAG, spawn, strip, distort, impactFrame, emit, step, pack, clear, screen, slow, freeze,
    /** 新的预算组（一次出牌一个）；groupLive(g) = 这一组还活着的精灵数。 */
    group() { gNext = gNext % 63 + 1; GLIVE[gNext] = 0; for (const e of act) if (e.g === gNext) GLIVE[gNext]++; return gNext; },
    groupLive(g) { return g > 0 ? GLIVE[g] : 0; },
    setUnit, clearUnits, unitFx, ignite, rim,
    /** 图集空闲生成完时回调一次（舞台挂 kick：省电 / 静止下补画常驻附着）。 */
    set onAtlasReady(fn) { atlasCb = typeof fn === 'function' ? fn : null; },
    setQuality, setAnchor(fn) { anchorFn = fn; }, setScale(fn) { scaleFn = fn; },
    setPalette(p) { palette = withDeep(Object.assign(defaultPalette(), p || {})); rampData = null; rampRev++; }, get palette() { return palette; },
    setReporter(fn) { reporter = fn; },
    get quality() { return qName; }, get q() { return Q; },
    /** 精灵实例数组（stride 个 float / 实例）；pack() 之后有效。 */
    get inst() { return SP; }, get stride() { return SP_FL; },
    get counts() { return { live: act.length, emitters: emitters.length, under: pk.nUnder, over: pk.nLow + pk.nHigh, units: units.size, strips: strips.length, stripVerts: pk.nStripU + pk.nStrip, dists: pk.nDist, impact: pk.nImpact, emit: pk.nEmit | 0 }; },
    /** 观感：缺省 'v3'。'v2' 只留给对比小样和旧路径回归。只影响之后放出的母题与绘制用的着色程序。 */
    get look() { return look; }, set look(v) { look = v === 'v2' ? 'v2' : 'v3'; },
    /** v3 泛光合成量（调参 / 量测：on = false 关掉泛光遍）。 */
    bloom3,
    get screenFx() { return screenOut; },
    setTimeScale(k) { timeK = k > 0 ? k : 1; }, get timeK() { return timeK; },
    get forceTier() { return forceTier; }, set forceTier(v) { forceTier = v || null; },
    /** 减少闪烁（设置 / prefers-reduced-motion）：冲击帧关、屏幕闪光 ×0.4。 */
    get reduceFlash() { return reduceFlash; }, set reduceFlash(v) { reduceFlash = !!v; if (reduceFlash) impact = null; },
    /** 分层显示（小样）：TAG 位掩码。 */
    get tagMask() { return tagMask; }, set tagMask(m) { tagMask = m >>> 0; },
    spawned() { return Object.assign({}, SPAWNED); },
    get time() { return T.t; }, get statusTime() { return T.statusT; },
    get timeScale() { return T.slowLeft > 0 ? T.slowK : 1; }, get frozen() { return T.freezeLeft > 0; },
    /** 导演时钟：onWarp(fn) 订阅顿帧 / 慢放变化（fn({ freeze 秒, slow 秒, k })，返回退订）；warp() 当前剩余；wallOf(导演秒) → 墙钟秒。 */
    onWarp(fn) { warpFns.push(fn); return () => { const i = warpFns.indexOf(fn); if (i >= 0) warpFns.splice(i, 1); }; },
    warp: warpState, wallOf,
    busy,
    hasStatus() {
      // syncUnits 也登记零状态单位。图集就绪时，只为正在显示的常驻精灵补画。
      for (const u of units.values()) {
        if (u.burn > 0 || u.vuln > 0 || u.weak > 0 || u.p1 > 0 || u.p2 > 0 ||
            u.block > 0 || u.ward > 0 || u.dazed || u.frost > 0 || u.frozen || u.armor > 0) return true;
      }
      for (const charge of charges.values()) {
        if (charge.n <= 2) return true;
      }
      return false;
    },
    chargeTell, chargeOf,
    anchor(ref, part, out) { return anchorFn ? anchorFn(ref, part, out) : false; },
    scaleOf(ref) { return scaleFn ? scaleFn(ref) || 1 : 1; },
    onCue(fn) { cues.push(fn); return () => { const i = cues.indexOf(fn); if (i >= 0) cues.splice(i, 1); }; },
    cue(c) { for (let i = 0; i < cues.length; i++) { try { cues[i](c); } catch (err) { report(err); } } },
    muteAttacks: false,
    /** 调试 / 测试：活着的元素快照（形状名、位置、年龄、层、语义层）与条带头部位置。 */
    probe() {
      const out = [];
      for (const e of act) { const age = T.t - e.born - e.delay; if (age < 0) continue; posOf(e, age, PP); out.push({ cell: cellName(e.cell), x: PP.x, y: PP.y, age, life: e.life, layer: e.layer, tag: e.tag }); }
      for (const s of strips) { const age = T.t - s.born - s.delay; if (age < 0) continue; const u = clamp01(age / s.life); if (s.path(1, age, u, P0) === false) continue; const hx = P0.x, hy = P0.y; s.path(0, age, u, P0); out.push({ cell: 'strip:' + (s.fam || 'ARC'), x: hx, y: hy, tx: P0.x, ty: P0.y, age, life: s.life, layer: 2, tag: s.tagBit }); }
      return out;
    },
    /* —— GL 侧取数据 —— */
    prepareAtlas,
    atlasData() {
      if (!atlasJob) { if (!canCanvas()) return null; atlasJob = makeAtlasJob(makeCanvas); }
      while (atlasJob.step());
      return atlasJob.data;
    },
    get atlasReady() { return !!atlasJob && atlasJob.done; }, get atlasMs() { return atlasJob ? atlasJob.ms : 0; },
    noiseData() { if (!noiseData) noiseData = buildNoise(); return noiseData; },
    rampData() { if (!rampData) rampData = buildRamps(rowsFromPalette(palette)); return rampData; },
    get rampRev() { return rampRev; },
  };
}

/** 缺省色板（与 src/ui/tokens.css 同值；游戏里由 paletteFromTokens 覆盖）。xxD = 自动推出的"深一档"。 */
export function defaultPalette() {
  return withDeep({
    p1: [0.498, 0.878, 0.941], p2: [0.941, 0.706, 0.353],
    star0: [1, 0.98, 0.94], star1: [0.914, 0.925, 0.969], star2: [0.651, 0.894, 1], starDeep: [0.247, 0.616, 0.902], starGold: [0.851, 0.788, 0.604],
    fire1: [1, 0.965, 0.816], fire2: [1, 0.608, 0.227], fire3: [1, 0.373, 0.541], fire4: [0.416, 0.141, 0.314],
    hit: [1, 0.965, 0.878], slash: [1, 0.851, 0.541], block: [0.561, 0.714, 1], vuln: [0.847, 0.659, 1], weak: [0.604, 0.639, 0.722],
    neutral: [0.69, 0.541, 0.247], soul: [0.78, 0.86, 1], brass: [0.78, 0.6, 0.32], ink: [0.114, 0.133, 0.271],
    // 敌人 / 首领出招色系（与 tokens.css --fx-foe-* 同值）
    foeWarn: [0.91, 0.227, 0.431], foeVoid: [0.545, 0.361, 0.965], foeFrost: [0.616, 0.608, 1], foeFlame: [0.753, 0.247, 0.643], foeEarth: [0.49, 0.435, 0.659],
    foeSun: [1, 0.29, 0.416], foeSpore: [0.878, 0.361, 0.831], foeWind: [0.435, 0.49, 1], foeAbyss: [0.78, 0.306, 0.902],
    // 凛的冰（与 tokens.css --ice-light / --ice-mid / --ice-deep 同值，vfx.test 核对）
    ice1: [0.859, 0.925, 0.973], ice2: [0.494, 0.714, 0.902], ice3: [0.290, 0.565, 0.784],
    plate1: [0.894, 0.914, 0.937], plate2: [0.545, 0.592, 0.651], plate3: [0.290, 0.333, 0.392],
  });
}
/** 深一档：离灰度拉开 1.35 倍再压到 0.8 亮度。 */
export function deepen(c, k) {
  k = k == null ? 1 : k;
  const g = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114, s = 1 + 0.35 * k, v = 1 - 0.2 * k;
  return [Math.max(0, Math.min(1, (g + (c[0] - g) * s) * v)), Math.max(0, Math.min(1, (g + (c[1] - g) * s) * v)), Math.max(0, Math.min(1, (g + (c[2] - g) * s) * v))];
}
function withDeep(p) {
  for (const k of ['p1', 'p2', 'block', 'vuln', 'slash', 'hit']) p[k + 'D'] = deepen(p[k]);
  return p;
}
export const VFX_TOKEN_KEYS = Object.freeze({
  p1: '--c-p1', p2: '--c-p2', star0: '--ch-lutia-1', star1: '--ch-lutia-2', star2: '--fx-star-glow', starDeep: '--fx-star-deep', starGold: '--ch-lutia-3',
  fire1: '--fx-fire-1', fire2: '--fx-fire-2', fire3: '--fx-fire-3', fire4: '--fx-fire-4', hit: '--fx-hit', slash: '--fx-slash', block: '--block',
  vuln: '--fx-vuln', weak: '--fx-weak', neutral: '--gold', soul: '--soul', ink: '--fx-num-stroke',
  foeWarn: '--fx-foe-warn', foeVoid: '--fx-foe-void', foeFrost: '--fx-foe-frost', foeFlame: '--fx-foe-flame', foeEarth: '--fx-foe-earth',
  foeSun: '--fx-foe-sun', foeSpore: '--fx-foe-spore', foeWind: '--fx-foe-wind', foeAbyss: '--fx-foe-abyss',
  ice1: '--ice-light', ice2: '--ice-mid', ice3: '--ice-deep',
  plate1: '--plate-light', plate2: '--plate-mid', plate3: '--plate-deep',
});
export function paletteFromTokens(tokens, parse) {
  const p = defaultPalette();
  for (const k in VFX_TOKEN_KEYS) { const v = tokens && tokens[VFX_TOKEN_KEYS[k]]; const c = v && parse ? parse(v) : null; if (c) p[k] = [c[0], c[1], c[2]]; }
  return withDeep(p);
}

/* ───────── GL ───────── */
function compile(gl, vs, fs, name) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { const m = gl.getShaderInfoLog(sh); gl.deleteShader(sh); gl.deleteProgram(p); throw new Error('vfx ' + name + ' 着色器编译失败：' + m); }
    gl.attachShader(p, sh); gl.deleteShader(sh);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('vfx ' + name + ' 着色器链接失败：' + gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const inf = gl.getActiveUniform(p, i); u[inf.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, inf.name); }
  return { p, u };
}
// 演员贴图上传会开启预乘。特效图集的 A 单独存细节，R 存距离场，上传时要保留两个通道的原值。
function bindDataTexture(gl, texture) {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
}
function tex2(gl, w, h, data, repeat, mip) {
  const t = gl.createTexture();
  bindDataTexture(gl, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  const wr = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (mip) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
  else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return t;
}

/**
 * GL 部分：三个程序 + 图集 / 噪声 / 渐变条三张贴图 + 三个动态缓冲。
 * 每帧先 upload() 一次（打包 + 传缓冲），再 draw('under' | 'over', xf, res, amb)：xf = [ox, oy, kpx]（设计 → 设备像素，含震屏）；res = [宽, 高]。
 * 'over' 段里：扭曲（先拷一张半分辨率场景）→ 低层精灵 → 条带 → 高层精灵 → 冲击帧（再拷一次，含本帧特效）。不写场景 alpha。
 */
export function createVfxGL(gl, vfx) {
  const SPg = compile(gl, SP_VS, SP_FS, 'sprite'), STg = compile(gl, ST_VS, ST_FS, 'strip'), DSg = compile(gl, DS_VS, DS_FS, 'scene');
  const atlasData = vfx.atlasReady ? vfx.atlasData() : null;   // 空闲分片还没生成完就先用空图集，不在建 GL 时同步补完（开战第一帧不卡 0.2–0.3 秒）
  const T = {
    atlas: tex2(gl, ATLAS, ATLAS, atlasData || new Uint8Array(ATLAS * ATLAS * 4), false, false),
    noise: tex2(gl, NOISE, NOISE, vfx.noiseData(), true, true),
    ramp: tex2(gl, RAMP_W, RAMP_ROWS, vfx.rampData(), false, false),
  };
  let rampRev = vfx.rampRev, atlasLoaded = !!atlasData;
  gl.useProgram(SPg.p); gl.uniform4fv(SPg.u.uCell, cellTable()); gl.useProgram(null);
  const mkVao = (nAttr, stride, divisor, cap) => {
    const vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, cap * stride * 4, gl.DYNAMIC_DRAW);
    for (let i = 0; i < nAttr; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, stride * 4, i * 16); gl.vertexAttribDivisor(i, divisor); }
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return { vao, buf };
  };
  const spV = mkVao(7, SP_FL, 1, SP_MAX), stV = mkVao(5, ST_FL, 0, ST_VMAX), dsV = mkVao(3, DS_FL, 1, DS_MAX);
  /* —— v3：精灵 / 条带的超集程序 + 泛光三件，第一次用到才编译；look === 'v2' 时一行都不走（SPg / STg 原样） —— */
  let G3 = null, emitMode = 0;
  function use3() {
    if (vfx.look !== 'v3') return null;
    if (G3 === false) return null;
    if (!G3) {
      try {
        const sp = compile(gl, SP_VS, SP3_FS, 'sprite3'), st = compile(gl, ST_VS, ST3_FS, 'strip3'), blur = compile(gl, BL_VS, BLUR_FS, 'blur3'), comp = compile(gl, BL_VS, COMP_FS, 'comp3');
        gl.useProgram(sp.p); gl.uniform4fv(sp.u.uCell, cellTable()); gl.useProgram(null);
        G3 = { sp, st, blur, comp, vao: gl.createVertexArray(), B: null };
      } catch (e) { G3 = false; if (typeof console !== 'undefined') console.error(e); return null; }
    }
    return G3;
  }
  function mkT(w, h) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { tex: t, fbo: f };
  }
  function dropB(B) { if (B) for (const k of ['a', 'b', 'c', 'd']) { gl.deleteTexture(B[k].tex); gl.deleteFramebuffer(B[k].fbo); } }
  /** v3 泛光：只把带自发光标志的特效画进 1/4 分辨率缓冲 → 窄高斯（1/4）+ 宽高斯（1/8，两轮）→ 叠回当前场景（先按发光强度垫暗、再加）。
   *  只在本帧有自发光实例时调用；不读场景、不动场景 alpha。返回后帧缓冲 / 视口 / 混合恢复成 draw() 里的状态。 */
  function bloom(P, xf, res, amb) {
    const g = G3, fb = gl.getParameter(gl.FRAMEBUFFER_BINDING), vp = gl.getParameter(gl.VIEWPORT);
    const w = Math.max(16, res[0] >> 2), h = Math.max(16, res[1] >> 2), w2 = Math.max(8, w >> 1), h2 = Math.max(8, h >> 1);
    if (!g.B || g.B.w !== w || g.B.h !== h) { dropB(g.B); g.B = { w, h, a: mkT(w, h), b: mkT(w, h), c: mkT(w2, h2), d: mkT(w2, h2) }; }
    const B = g.B, s = w / res[0], x4 = [xf[0] * s, xf[1] * s, xf[2] * s], r4 = [res[0] * s, res[1] * s];
    gl.bindFramebuffer(gl.FRAMEBUFFER, B.a.fbo); gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    emitMode = 1;
    drawSprites(0, P.nUnder + P.nLow + P.nHigh, x4, r4, amb);
    drawStrips(0, P.nStripU + P.nStrip, x4, r4, amb);
    emitMode = 0;
    gl.disable(gl.BLEND); gl.bindVertexArray(g.vao);
    gl.useProgram(g.blur.p); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(g.blur.u.uSrc, 0);
    const pass = (src, dst, dw, dh, dx, dy) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo); gl.viewport(0, 0, dw, dh); gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.uniform2f(g.blur.u.uDir, dx, dy); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    pass(B.a, B.b, w, h, 1 / w, 0); pass(B.b, B.a, w, h, 0, 1 / h);
    pass(B.a, B.c, w2, h2, 1 / w2, 0); pass(B.c, B.d, w2, h2, 0, 1 / h2);
    pass(B.d, B.c, w2, h2, 2 / w2, 0); pass(B.c, B.d, w2, h2, 0, 2 / h2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.useProgram(g.comp.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, B.a.tex); gl.uniform1i(g.comp.u.uB1, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, B.d.tex); gl.uniform1i(g.comp.u.uB2, 1);
    const bk = vfx.bloom3;
    gl.uniform3f(g.comp.u.uK, bk.k1, bk.k2, bk.dark);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.activeTexture(gl.TEXTURE0);
  }
  let copy = null, packed = null, frameKey = -1;
  function ensureCopy(w, h) {
    if (copy && copy.w === w && copy.h === h) return copy;
    if (copy) { gl.deleteTexture(copy.tex); gl.deleteFramebuffer(copy.fbo); }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const f = gl.createFramebuffer(), prev = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, prev);
    copy = { tex: t, fbo: f, w, h };
    return copy;
  }
  /** 把当前绑定的场景 FBO 拷成半分辨率（扭曲 / 冲击帧读它）。 */
  function grab(res) {
    const src = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const w = Math.max(16, res[0] >> 1), h = Math.max(16, res[1] >> 1);
    ensureCopy(w, h);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copy.fbo);
    gl.disable(gl.SCISSOR_TEST);
    gl.blitFramebuffer(0, 0, res[0], res[1], 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, src);
  }
  function uni(P, xf, res, amb) {
    gl.uniform3f(P.u.uXf, xf[0], xf[1], xf[2]);
    gl.uniform2f(P.u.uRes, res[0], res[1]);
    if (P.u.uAmb) gl.uniform3f(P.u.uAmb, amb[0], amb[1], amb[2]);
    if (P.u.uKpx) gl.uniform1f(P.u.uKpx, xf[2]);
  }
  function bindTex(P) {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.atlas); if (P.u.uAtlas) gl.uniform1i(P.u.uAtlas, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.noise); if (P.u.uNoise) gl.uniform1i(P.u.uNoise, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.ramp); if (P.u.uRamp) gl.uniform1i(P.u.uRamp, 2);
  }
  function drawSprites(first, n, xf, res, amb) {
    if (!n) return;
    const g3 = use3(), PG = g3 ? g3.sp : SPg;
    gl.useProgram(PG.p); uni(PG, xf, res, amb); bindTex(PG);
    if (g3) gl.uniform1f(PG.u.uEmit, emitMode);
    gl.bindVertexArray(spV.vao); gl.bindBuffer(gl.ARRAY_BUFFER, spV.buf);
    if (first > 0) for (let i = 0; i < 7; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, SP_FL * 4, first * SP_FL * 4 + i * 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    if (first > 0) for (let i = 0; i < 7; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, SP_FL * 4, i * 16);
  }
  function drawStrips(first, n, xf, res, amb) {
    if (!n) return;
    const g3 = use3(), PG = g3 ? g3.st : STg;
    gl.useProgram(PG.p); uni(PG, xf, res, amb); bindTex(PG);
    if (g3) gl.uniform1f(PG.u.uEmit, emitMode);
    gl.bindVertexArray(stV.vao);
    gl.drawArrays(gl.TRIANGLES, first, n);
  }
  const lastXf = [0, 0, 1], lastRes = [1, 1];
  let lastAmb = WHITE, covT = null;
  /** 量"前景特效挡住了多少"（制作人 2026-11-21：施放期间人物头部 ROI 的平均遮挡要低）：把 over 段的精灵 + 条带单独画进一张 ROI 大小的透明 FBO，读回平均 α。roi = { x, y, w, h }（设计坐标）。 */
  function coverage(roi) {
    if (!packed) return 0;
    const k = lastXf[2], dx = Math.round(lastXf[0] + roi.x * k), dy = Math.round(lastXf[1] + roi.y * k), w = Math.max(1, Math.round(roi.w * k)), h = Math.max(1, Math.round(roi.h * k));
    const prevFb = gl.getParameter(gl.FRAMEBUFFER_BINDING), vp = gl.getParameter(gl.VIEWPORT);
    if (!covT || covT.w !== w || covT.h !== h) {
      if (covT) { gl.deleteTexture(covT.tex); gl.deleteFramebuffer(covT.fbo); }
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); gl.bindTexture(gl.TEXTURE_2D, null);
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      covT = { tex: t, fbo: f, w, h };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, covT.fbo);
    gl.viewport(-dx, -(lastRes[1] - dy - h), lastRes[0], lastRes[1]);
    gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    drawSprites(packed.nUnder, packed.nLow + packed.nHigh, lastXf, lastRes, lastAmb);
    drawStrips(packed.nStripU, packed.nStrip, lastXf, lastRes, lastAmb);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindVertexArray(null); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb); gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    let sum = 0; for (let i = 3; i < px.length; i += 4) sum += px[i];
    return sum / (w * h * 255);
  }
  vfx.coverage = coverage;
  function drawScene(first, n, xf, res) {
    if (!n || !copy) return;
    gl.useProgram(DSg.p); uni(DSg, xf, res, WHITE);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, copy.tex); gl.uniform1i(DSg.u.uCopy, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.noise); gl.uniform1i(DSg.u.uNoise, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.ramp); gl.uniform1i(DSg.u.uRamp, 2);
    gl.bindVertexArray(dsV.vao); gl.bindBuffer(gl.ARRAY_BUFFER, dsV.buf);
    if (first > 0) for (let i = 0; i < 3; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, DS_FL * 4, first * DS_FL * 4 + i * 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    if (first > 0) for (let i = 0; i < 3; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, DS_FL * 4, i * 16);
  }
  return {
    /** 每帧先 upload 一次（打包 + 传缓冲），再按段 draw。 */
    upload() {
      if (!atlasLoaded && (vfx.atlasReady || vfx.counts.live > 0)) {
        const data = vfx.atlasData();
        if (data) {
          bindDataTexture(gl, T.atlas);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ATLAS, ATLAS, gl.RGBA, gl.UNSIGNED_BYTE, data);
          gl.bindTexture(gl.TEXTURE_2D, null);
          atlasLoaded = true;
        }
      }
      if (rampRev !== vfx.rampRev) {
        bindDataTexture(gl, T.ramp);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, RAMP_W, RAMP_ROWS, gl.RGBA, gl.UNSIGNED_BYTE, vfx.rampData());
        gl.bindTexture(gl.TEXTURE_2D, null);
        rampRev = vfx.rampRev;
      }
      packed = vfx.pack();
      const n = packed.nUnder + packed.nLow + packed.nHigh;
      if (n > 0) { gl.bindBuffer(gl.ARRAY_BUFFER, spV.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, packed.sp, 0, n * SP_FL); }
      const nsv = packed.nStripU + packed.nStrip;
      if (nsv > 0) { gl.bindBuffer(gl.ARRAY_BUFFER, stV.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, packed.st, 0, nsv * ST_FL); }
      const nd = packed.nDist + packed.nImpact;
      if (nd > 0) { gl.bindBuffer(gl.ARRAY_BUFFER, dsV.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, packed.ds, 0, nd * DS_FL); }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      frameKey++;
      return packed;
    },
    draw(range, xf, res, amb) {
      if (!packed) return 0;
      amb = amb || WHITE;
      const P = packed;
      const g3 = P.nEmit > 0 && vfx.bloom3.on && vfx.q.dist ? use3() : null;   // v3：本帧有自发光实例才跑泛光（待机 / v2 / 低画质不跑）
      const nAll = range === 'under' ? P.nUnder + P.nStripU : P.nLow + P.nHigh + P.nStrip + P.nDist + P.nImpact + (g3 ? 1 : 0);
      if (!nAll) return 0;
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);   // 不写 alpha（alpha 只记演员覆盖）
      lastXf[0] = xf[0]; lastXf[1] = xf[1]; lastXf[2] = xf[2]; lastRes[0] = res[0]; lastRes[1] = res[1]; lastAmb = amb;
      if (range === 'under') { drawSprites(0, P.nUnder, xf, res, amb); drawStrips(0, P.nStripU, xf, res, amb); }
      else {
        if (P.nDist) { gl.disable(gl.BLEND); grab(res); gl.enable(gl.BLEND); drawScene(0, P.nDist, xf, res); }
        drawSprites(P.nUnder, P.nLow, xf, res, amb);
        drawStrips(P.nStripU, P.nStrip, xf, res, amb);
        drawSprites(P.nUnder + P.nLow, P.nHigh, xf, res, amb);
        if (g3) bloom(P, xf, res, amb);
        if (P.nImpact) { gl.disable(gl.BLEND); grab(res); gl.enable(gl.BLEND); drawScene(P.nDist, P.nImpact, xf, res); }
      }
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE0);
      return nAll;
    },
    get frame() { return frameKey; },
    dispose() {
      try {
        for (const P of [SPg, STg, DSg]) gl.deleteProgram(P.p);
        if (G3) { for (const k of ['sp', 'st', 'blur', 'comp']) gl.deleteProgram(G3[k].p); gl.deleteVertexArray(G3.vao); dropB(G3.B); }
        for (const t of [T.atlas, T.noise, T.ramp]) gl.deleteTexture(t);
        for (const v of [spV, stV, dsV]) { gl.deleteBuffer(v.buf); gl.deleteVertexArray(v.vao); }
        if (copy) { gl.deleteTexture(copy.tex); gl.deleteFramebuffer(copy.fbo); }
        if (covT) { gl.deleteTexture(covT.tex); gl.deleteFramebuffer(covT.fbo); }
        if (vfx.coverage === coverage) vfx.coverage = null;
      } catch (e) { /* 上下文已丢 */ }
    },
  };
}

/* ───────── 演员着色器里的常驻附着（游戏 FS_ACTOR 与小样精灵着色器共用；要求宿主先定义 tap(vec2 设备像素偏移)，以及 uNoise） ─────────
 * uStat = (灼烧 0..1, 引燃脉冲 0..1, 易伤 0/1（+ 施放描边光编码）, 虚弱 0/1)；uStatT = 秒；uStatPx = 设备像素 / 设计像素。
 * uStatGeo = (脚底 y, 身高, 头部中心 x, y)，设备像素、y 向下（舞台每个演员写一次；宿主不写时为 0 → 退回无几何的写法）。
 * statusFx(P, a0) → 预乘色，叠在演员之上（只落在剪影内）；burnBody(c, P, a0) → 灼烧对身体颜色的改动（FS_ACTOR 只在有灼烧时调）。
 * 灼烧 v2「余烬热染」（制作人 2026-11-22 选定，小样 doc/twin-spire/art/灼烧表现_v2/）：剪影外不冒火——身体从脚往上压一层橙红色调（像被火光照着，层数越高爬得越高）、
 *   下半身剪影内侧一线暖光、身上零星余烬亮斑；世界层另有往上飘的余烬（vfx.js burnSprites）。头部不染。
 *   （旧版"剪影外缘整圈往上窜的火舌"把怪物盖住，坑_特效 VX42。）
 * 易伤 v2（战斗视觉岗 2026-11-22）：上半身外缘内侧一线冷紫光（从上往下淡，头部不画、慢呼吸），世界层脚下冷紫细环 + 层数碎晶（vulnSprites）。
 *   旧版的整身紫色噪点裂纹去掉（盖模型）。和灼烧区分：冷紫 vs 橙红、从上往下 vs 从下往上、碎晶在地上 vs 余烬往上飘。 */
const GLSL_HEAD = `
uniform vec4 uStat;
uniform vec2 uIceStat;
uniform float uStatT, uStatPx, uStatN;
uniform vec3 uFire1, uFire2, uFire3, uFire4, uVulnCol, uIce1, uIce2, uIce3;
uniform vec4 uStatGeo;
// 只认实心剪影（战斗视觉岗 2026-11-21）：半透明的门扇 / 帷幕 / 光晕（α < 0.4）不当身体
float fSolid(float a){ return smoothstep(0.4, 0.8, a); }
// 离脚底的相对高度（0 = 脚底，1 = 头顶）；头部遮罩（脸上不放状态效果）
float bHy(vec2 P){ return uStatGeo.y > 0.0 ? (uStatGeo.x - P.y) / uStatGeo.y : 0.5; }
float bHeadOff(vec2 P){ float r = uStatGeo.y*0.2; return uStatGeo.y > 0.0 ? smoothstep(r*0.8, r*1.2, length(P - uStatGeo.zw)) : 1.0; }
// 剪影内缘（离边 px 以内的实心像素）：按实心阈值取剪影——原始 α 判会在半透明门扇 / 帷幕上、抗锯齿边上也画一圈（burn_edges 量到衡 1199 px 出剪影）
float innerRim(float a0, float px){
  float aIn = min(min(fSolid(tap(vec2(px, 0.0)).a), fSolid(tap(vec2(-px, 0.0)).a)), min(fSolid(tap(vec2(0.0, px)).a), fSolid(tap(vec2(0.0, -px)).a)));
  float s0 = fSolid(a0);
  return step(0.3, clamp(s0 - aIn, 0.0, 1.0)) * s0;
}
bool isBurnV3(){ return uStat.x >= 1.5; }
float burnVal(){ return uStat.x >= 1.5 ? max(uStat.x - 2.0, 0.0) : uStat.x; }
float burnTop(){ float bx = burnVal(); return 0.3 + 0.5*max(bx, 0.35*uStat.y) + 0.15*uStat.y; }   // 热往上爬多高（相对身高；层数越高越高，引燃那一下窜高）
float splitVal(vec2 P){
  float rx = uStatGeo.y > 0.0 ? (P.x - uStatGeo.z) / max(uStatGeo.y * 0.34, 1.0) : 0.0;
  float wn = texture(uNoise, P / (uStatPx * 36.0)).g - 0.5;
  return rx * 0.82 + (bHy(P) - 0.36) * 0.50 + wn * 0.34;
}
float moltenCore(vec2 P, float a0, float bv){
  float rC = (16.0 - 3.0 * bv) * uStatPx;
  float r2 = rC * 0.55;
  float d1 = min(min(fSolid(tap(vec2(rC, 0.0)).a), fSolid(tap(vec2(-rC, 0.0)).a)), min(fSolid(tap(vec2(0.0, rC)).a), fSolid(tap(vec2(0.0, -rC)).a)));
  float d2 = min(min(fSolid(tap(vec2(r2, r2)).a), fSolid(tap(vec2(-r2, r2)).a)), min(fSolid(tap(vec2(r2, -r2)).a), fSolid(tap(vec2(-r2, -r2)).a)));
  float dIn = min(d1, d2) * fSolid(a0);
  float hy = bHy(P), ho = bHeadOff(P);
  float cx = uStatGeo.y > 0.0 ? abs(P.x - uStatGeo.z) / max(uStatGeo.y * 0.34, 1.0) : 0.0;
  float centerMask = 1.0 - smoothstep(0.32 + 0.16 * bv, 0.88 + 0.16 * bv, cx);
  float wn = texture(uNoise, vec2(P.x / (uStatPx * 28.0), P.y / (uStatPx * 32.0) + uStatT * 0.38)).r;
  float vMask = smoothstep(0.10, 0.24, hy) * (1.0 - smoothstep(0.34 + 0.22 * bv, 0.66 + 0.10 * bv, hy - (wn - 0.5) * 0.14));
  return dIn * centerMask * vMask * ho;
}
vec4 burnFx(vec2 P, float a0){
  vec4 o = vec4(0.0);
  float s0 = fSolid(a0), bv = burnVal();
  float k = max(bv, 0.35*uStat.y);
  float hy = bHy(P), ho = bHeadOff(P), top = burnTop();
  if (!isBurnV3()) {
    float heat = (1.0 - smoothstep(top*0.45, top, hy)) * ho;
    float fl = texture(uNoise, vec2(P.x/(uStatPx*70.0), uStatT*0.55)).r;              // 慢闪
    float rim = innerRim(a0, 3.0*uStatPx) * heat * (0.55 + 0.45*fl);                 // 下半身剪影内侧一线暖光（边缘被火从下面照亮）
    o.rgb += uFire2*rim*(0.7 + 0.3*k); o.a += rim*0.6;
    // 余烬亮斑：高频噪声的峰，慢慢往上漂；层数越高越多
    float w = texture(uNoise, vec2(P.x/(uStatPx*30.0), P.y/(uStatPx*30.0) + uStatT*0.22)).g;
    float th = 0.86 - 0.08*k;
    float sp = smoothstep(th, th + 0.02, w) * s0 * heat;
    float spc = smoothstep(th + 0.035, th + 0.05, w);
    o.rgb += mix(uFire2, uFire1, spc)*sp; o.a += sp*0.85;
    return o;
  }
  if (uIceStat.y > 0.5) {
    float mc = moltenCore(P, a0, k);
    if (mc > 0.01) {
      float pulse = 0.82 + 0.18 * sin(uStatT * 3.4);
      float w = texture(uNoise, vec2(P.x / (uStatPx * 22.0), P.y / (uStatPx * 22.0) + uStatT * 0.28)).g;
      float crack = smoothstep(0.70 - 0.08 * k, 0.78 - 0.06 * k, w) * mc;
      float sp = smoothstep(0.84 - 0.06 * k, 0.87 - 0.06 * k, w) * mc;
      vec3 emberCol = mix(uFire3, mix(uFire2, uFire1, 0.65), sp);
      o.rgb += emberCol * (crack * 0.55 + sp * 0.85) * pulse;
      o.a += (crack * 0.45 + sp * 0.72) * pulse;
    }
    return o;
  }
  float fZone = (uIceStat.x > 0.001) ? (1.0 - smoothstep(-0.06, 0.07, splitVal(P))) : 1.0;
  float fn = texture(uNoise, vec2(P.x / (uStatPx * 46.0), P.y / (uStatPx * 52.0) + uStatT * 0.42)).r;
  float tongueH = top * (0.76 + 0.38 * fn);
  float heat = (1.0 - smoothstep(tongueH * 0.42, tongueH, hy)) * ho * fZone;
  float fl = texture(uNoise, vec2(P.x / (uStatPx * 56.0), uStatT * 0.72)).r;
  float rim = innerRim(a0, 3.2 * uStatPx) * heat * (0.62 + 0.38 * fl);
  vec3 rimCol = mix(uFire3, mix(uFire2, uFire1, 0.45), smoothstep(0.4, 0.9, fl));
  o.rgb += rimCol * rim * (0.85 + 0.3 * k); o.a += rim * 0.72;
  float w = texture(uNoise, vec2(P.x / (uStatPx * 24.0), P.y / (uStatPx * 24.0) + uStatT * 0.26)).g;
  float th = 0.85 - 0.08 * k + 0.08 * hy;
  float sp = smoothstep(th, th + 0.02, w) * s0 * heat;
  float spc = smoothstep(th + 0.03, th + 0.05, w);
  o.rgb += mix(mix(uFire3, uFire2, 0.65), uFire1, spc) * sp; o.a += sp * 0.90;
  return o;
}
vec3 burnBody(vec3 c, vec2 P, float a0){
  float bv = burnVal(), k = max(bv, 0.35*uStat.y);
  float hy = bHy(P), ho = bHeadOff(P), top = burnTop();
  if (!isBurnV3()) {
    float heat = (1.0 - smoothstep(top*0.2, top, hy)) * ho;
    float fl = 0.8 + 0.2*texture(uNoise, vec2(P.x/(uStatPx*70.0), uStatT*0.55)).r;
    vec3 lit = c*vec3(1.02, 0.56, 0.36) + uFire2*0.12;                               // 一层橙红色调：压绿压蓝（不往黄走免得读成"镀金"，不加粉免得读成肉色，坑_特效 VX44）
    return mix(c, lit, clamp(heat*fl*(0.45 + 0.4*k), 0.0, 0.78));
  }
  if (uIceStat.y > 0.5) return c;   // 灼烧 + 冻结由 iceBody 统一做"外冰内熔芯"，避免先染橘再被冰蓝压灰
  float fZone = (uIceStat.x > 0.001) ? (1.0 - smoothstep(-0.06, 0.07, splitVal(P))) : 1.0;
  float fn1 = texture(uNoise, vec2(P.x / (uStatPx * 48.0), P.y / (uStatPx * 56.0) + uStatT * 0.36)).r;
  float fn2 = texture(uNoise, vec2(P.x / (uStatPx * 22.0), P.y / (uStatPx * 24.0) + uStatT * 0.52)).g;
  float tongueH = top * (0.76 + 0.36 * fn1);
  float softHeat = (1.0 - smoothstep(tongueH * 0.18, tongueH, hy)) * ho * fZone;
  float hardBand = smoothstep(tongueH * 0.58 - 0.03, tongueH * 0.58 + 0.03, tongueH - hy) * ho * fZone;
  float charLine = smoothstep(0.72 - 0.08 * k, 0.82, fn2) * softHeat;
  float fl = 0.84 + 0.16 * fn1;
  vec3 outerTint = c * vec3(1.04, 0.52, 0.34) + mix(uFire3, uFire2, 0.45) * 0.14;
  vec3 hotCore = c * vec3(1.12, 0.62, 0.36) + mix(uFire2, uFire1, 0.24) * 0.22;
  c = mix(c, outerTint, clamp(softHeat * fl * (0.48 + 0.38 * k), 0.0, 0.78));
  c = mix(c, hotCore, clamp(hardBand * (0.28 + 0.28 * k), 0.0, 0.60));
  c = mix(c, mix(uFire2, uFire1, 0.55), clamp(charLine * 0.52, 0.0, 0.55));
  return c;
}
vec3 iceBody(vec3 c, vec2 P, float a0){
  float s0 = fSolid(a0);
  if (s0 < 0.01) return c;
  float hy = bHy(P), ho = bHeadOff(P);
  float fr = uIceStat.x, fz = uIceStat.y;
  float bv = burnVal();
  bool hasBurn = isBurnV3() && (bv > 0.001 || uStat.y > 0.001);
  if (fr > 0.001 && fz < 0.5) {
    float iZone = hasBurn ? smoothstep(-0.07, 0.06, splitVal(P)) : 1.0;
    float top = 0.30 + 0.58 * fr;
    float climb = (1.0 - smoothstep(top * 0.22, top, hy)) * ho * iZone;
    float wc = texture(uNoise, P / (uStatPx * 34.0)).g;
    float rime = smoothstep(0.42 - 0.14 * fr, 0.76, wc) * climb;
    vec3 chill = c * vec3(0.76, 0.90, 1.08) + uIce2 * 0.11;
    vec3 pale = mix(chill, mix(uIce2, uIce1, 0.65), 0.46);
    c = mix(c, chill, clamp(climb * (0.36 + 0.36 * fr), 0.0, 0.68));
    c = mix(c, pale, clamp(rime * 0.55, 0.0, 0.56));
  }
  if (fz > 0.5) {
    float bodyK = mix(0.42, 0.78, ho);
    float wc = texture(uNoise, P / (uStatPx * 46.0)).g;
    vec3 glazed = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))) * vec3(0.74, 0.90, 1.08), c * vec3(0.72, 0.90, 1.12), 0.58) + uIce2 * 0.15;
    float diag = (P.x * 0.68 + P.y * 0.52) / (uStatPx * 58.0);
    float facet = smoothstep(0.35, 0.65, fract(diag * 0.75 + wc * 0.14));
    vec3 frozenCol = mix(c, glazed, bodyK * 0.74);
    frozenCol = mix(frozenCol, mix(frozenCol * 0.88, uIce1, 0.24), (1.0 - facet) * 0.28 * bodyK);
    if (hasBurn) {
      float k = max(bv, 0.40 * uStat.y);
      float mc = moltenCore(P, a0, k);
      float pulse = 0.82 + 0.18 * sin(uStatT * 3.4);
      float wn2 = texture(uNoise, vec2(P.x / (uStatPx * 20.0), P.y / (uStatPx * 20.0) + uStatT * 0.32)).g;
      vec3 coreHeat = mix(uFire3 * 0.92, mix(uFire2, uFire1, 0.42), clamp(mc * (0.55 + 0.45 * wn2) * pulse, 0.0, 1.0));
      vec3 molten = c * vec3(1.12, 0.40, 0.20) + coreHeat * (0.42 + 0.32 * k);
      c = mix(frozenCol, molten, clamp(mc * (0.78 + 0.22 * k), 0.0, 0.92));
    } else {
      c = frozenCol;
    }
  }
  return c;
}
vec4 iceFx(vec2 P, float a0){
  vec4 o = vec4(0.0);
  float s0 = fSolid(a0);
  if (s0 < 0.01) return o;
  float hy = bHy(P), ho = bHeadOff(P);
  float fr = uIceStat.x, fz = uIceStat.y;
  float bv = burnVal();
  bool hasBurn = isBurnV3() && (bv > 0.001 || uStat.y > 0.001);
  if (fr > 0.001 && fz < 0.5) {
    float spv = splitVal(P);
    float iZone = hasBurn ? smoothstep(-0.07, 0.06, spv) : 1.0;
    float top = 0.30 + 0.58 * fr;
    float zone = (1.0 - smoothstep(top * 0.38, top, hy)) * ho * iZone;
    float wc = texture(uNoise, P / (uStatPx * 30.0)).g;
    float tw = 0.76 + 0.24 * sin(uStatT * 2.1 + P.x / (uStatPx * 36.0));
    float rim = innerRim(a0, 2.2 * uStatPx) * zone * smoothstep(0.28, 0.68, wc);
    float ra = rim * (0.36 + 0.30 * fr) * tw;
    o.rgb += mix(uIce2, uIce1, 0.58) * ra; o.a += ra * 0.55;
    float w = texture(uNoise, vec2(P.x / (uStatPx * 22.0), P.y / (uStatPx * 22.0) - uStatT * 0.05)).g;
    float th = 0.89 - 0.05 * fr;
    float sp = smoothstep(th, th + 0.02, w) * s0 * zone * tw;
    o.rgb += mix(uIce1, vec3(1.0), 0.65) * sp; o.a += sp * 0.75;
    if (hasBurn) {
      float seam = smoothstep(0.06, 0.0, abs(spv)) * (1.0 - smoothstep(top * 0.45, top + 0.15, hy)) * s0 * ho;
      o.rgb += vec3(0.95, 0.97, 1.0) * seam * 0.38; o.a += seam * 0.36;
    }
  }
  if (fz > 0.5) {
    float hoK = mix(0.45, 1.0, ho);
    float rim = innerRim(a0, 2.4 * uStatPx);
    float sh = 0.88 + 0.12 * sin(uStatT * 1.6);
    float ra = rim * 0.52 * sh * hoK;
    o.rgb += mix(uIce2, uIce1, 0.72) * ra; o.a += ra * 0.56;
    float d = fract((P.x * 0.64 + P.y * 0.56) / (uStatPx * 92.0) - uStatT * 0.04);
    float b1 = (1.0 - smoothstep(0.02, 0.075, abs(d - 0.28))) * 0.34;
    float b2 = (1.0 - smoothstep(0.008, 0.025, abs(d - 0.40))) * 0.42;
    float gloss = (b1 + b2) * s0 * hoK;
    o.rgb += mix(uIce1, vec3(1.0), 0.75) * gloss; o.a += gloss * 0.55;
  }
  return o;
}
vec4 statusFx(vec2 P, float a0){
  vec4 o = vec4(0.0);
  if (uStat.x > 0.001 || uStat.y > 0.001) o += burnFx(P, a0);
  if (uIceStat.x > 0.001 || uIceStat.y > 0.001) o += iceFx(P, a0);
  float vulnOn = step(0.95, uStat.z);
  float rimK = vulnOn > 0.5 ? (uStat.z - 1.0) / 0.9 : uStat.z / 0.45;
  if (rimK > 0.01) {                                                                 // 施放者描边光：剪影外缘一线暖白细光（不是一团雾）
    float aOut = max(max(tap(vec2(2.0*uStatPx, 0.0)).a, tap(vec2(-2.0*uStatPx, 0.0)).a), max(tap(vec2(0.0, 2.0*uStatPx)).a, tap(vec2(0.0, -2.0*uStatPx)).a));
    float edge = clamp(aOut - a0, 0.0, 1.0);
    float ra = step(0.3, edge) * rimK * 0.85;
    o.rgb += vec3(1.0, 0.95, 0.82) * ra; o.a += ra * 0.8;
  }
  if (vulnOn > 0.5) {                                                                // 易伤：上半身外缘内侧一线冷紫光，从上往下淡（和灼烧的"从下往上"反向），头部不画
    float hy = bHy(P);
    float up = smoothstep(0.22, 0.55, hy) * bHeadOff(P);
    float rim = innerRim(a0, 3.5*uStatPx) * up;
    float va = rim * (0.95 + 0.15*sin(uStatT*2.6));
    o.rgb += mix(uVulnCol, vec3(1.0), 0.2) * va; o.a += va*0.8;
  }
  return o;
}`;
export const GLSL_STATUS = GLSL_HEAD;
