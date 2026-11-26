/* 全局舞台（统一渲染 v1 · 应用级）：整个应用一块常驻 WebGL2 画布（#app 最底层），由"场景"驱动；战斗只是其中一个场景。
 * 规格与接口说明：D:\workspace\html\doc\twin-spire\dev\统一渲染_接入_v1.md（§2 全局舞台接口）。
 *
 * 一帧（只在场景需要时画；≤ 30fps 待机 / 动作 60fps；隐藏即停；省电只画静帧）：
 *   ① 环境（折隙：虫洞壁、星丝、星潮环、远端的窗 = 程序生成的星球、地平线雾、白瓷星盘平台）→ 环境 FBO（画质档 1 / 0.75 / 0.5 倍分辨率；
 *      只在时间走过 1/30 秒、参数变了、转场中才重画）
 *   ② 环境 → 场景 FBO（带震屏偏移；alpha 写 0）→ 地面贴花（本机光圈、点光光斑）→ 世界层（战斗 = 骨骼演员：影子 + 每个演员 scratch 合成后整体着色）
 *   ③ 后期（微泛光、高光肩部压缩、按幕 LUT（人物只吃 35%）、暗角、颗粒）→ 画布。HUD / 卡牌是 DOM，不经过这里。
 * 坐标：一律设计坐标（1600×900），舞台按 #app 的等比缩放 + 留黑换算成画布像素；留黑区照样画（折隙自然延伸）。
 * 性能：着色器创建时编译（KHR_parallel_shader_compile 时不阻塞），可用后每个程序真画一次预热；帧里不建 GPU 资源、零分配。
 */
import { createRenderer as createMeshGL } from '../actors/mesh_rig.js';
import { createLoop } from '../actors/loop.js';
import { FOLD, PLANS, PLAN, W as DW, H as DH } from '../battle/layout.js';
import { VS_FULL, VS_RECT, FS_ENV, FS_COPY, FS_DECAL, FS_ACTOR, FS_ACTOR_LITE, FS_POST } from './shaders.js';
import { actRig, actKey, makeLut, makeNoise, TOKEN_KEYS, parseColor } from './palette.js';
import { PALETTE } from './palette_data.js';
import { getTide, foldDist } from './tide.js';
import { createLights } from './lights.js';
import { getPowerSave, onPowerSave } from './power.js';
import { fsAstro, FS_SKY, FS_VEIL, pageUniforms } from './shaders_pages.js';
import { attachFillLayers } from './fill_layers.js';
import { createVfx, createVfxGL, paletteFromTokens, VFX_TOKEN_KEYS, FIRE_SCHEMES, fireTokenKeys } from './vfx.js';
import { createWorldUI, createWorldGL, WUI_VS, WUI_FS } from './world_ui.js';
import { buildEnv2, look2Params, attachLook2Layers } from './stage_look2.js';   // 战场精修 v2（?stagelook=v2；缺省 v1 = 现状）

const KEY = '__tsStage';
const MAX_PX = 2.6e6;                 // 画布像素封顶（1600×900×1.8；更大的窗按比例降）
const ENV_DT = 1 / 30;                // 环境层最多 30 次 / 秒（动作 60fps 时环境隔帧复用）
const FPS_IDLE = 30, FPS_ACT = 60;    // 与演员流畅模式一致（制作人 2026-11-20）
export const QUALITY = Object.freeze({
  high: { env: 1, bloom: true, grain: true },
  mid: { env: 0.75, bloom: true, grain: true },
  low: { env: 0.5, bloom: false, grain: false },
});
export const QUALITY_KEY = 'ts.render.quality';

/* ───────── 场景注册 ───────── */
/** 场景 = 一组舞台参数（同一套着色器，切场景只换参数，所以场景之间能平滑过渡 / 跃迁）。
 *  字段：draw（false = 不画、画布藏起来、零循环）、act（色板幕）、platA（星盘平台）、winA（远端的窗）、tide（星潮环）、fps（待机帧率，0 = 静帧）、
 *  post（后期）、follow（震屏跟随的 DOM 选择器；战斗 = '#ts-world'）。页面重设计岗用 registerScene 加自己的场景。 */
const SCENES = new Map();
const BASE = Object.freeze({ draw: true, act: '1', platA: 0, winA: 1, tide: 1, fps: FPS_IDLE, post: 1, follow: null, dim: 0 });
export function registerScene(id, def) { SCENES.set(id, Object.freeze(Object.assign({}, BASE, def || {}))); }
export function sceneDef(id) { return SCENES.get(id) || SCENES.get('none'); }
registerScene('none', { draw: false, fps: 0 });
registerScene('fold', { platA: 0, winA: 1 });                                   // 通用背景：折隙 + 远端的窗（菜单 / 局内页面可用）
registerScene('page', { prog: 'veil', platA: 0, winA: 0, tide: 0, fps: 0, dim: 0, V: [800, 430], L: [-80, -120] });   // 局外 / 局内页面底（选角、奖励、商店、营地、事件、星匣、结算…）：隙光帷幕（只有面和点，FS_VEIL）；静帧（只在切换 / 参数变时画，待机 0 循环）。UI 美术 2026-11-21 替换旧的折隙壁 + 远端的窗
registerScene('pagefold', { platA: 0, winA: 1, tide: 0, fps: 0, dim: 0.35 });   // 旧页面底（折隙 + 远端的窗）：只给对比用，URL ?pagebg=fold（src/run/ui/app.js）
registerScene('battle', { platA: 1, winA: 1, follow: '#ts-world' });            // 战斗：+ 白瓷星盘平台、骨骼演员、点光
// 页面落地 v1（美术策划 2026-11-21）：两个页面场景各用自己的程序（prog），不进 FS_ENV（统一渲染坑 U1）。参数走 setScene / setParams 的非数值字段（S.cur 里原样保存）。
registerScene('home', { prog: 'sky', platA: 0, winA: 0, fps: FPS_IDLE, fpsMax: FPS_IDLE });     // 主页②：星盘仪背后的深空 + 底板透镜 + 盘前浮台；星潮从盘心外扩（30fps，省电 = 静帧）
registerScene('homestill', { prog: 'sky', platA: 0, winA: 0, tide: 0, fps: 0 });   // 局外页（归途星图）：主页同一片深空，但静帧（没有星潮、待机 0 循环；UI 美术 2026-11-21）
registerScene('astro', { prog: 'astro', platA: 0, winA: 0, tide: 0, fps: 0 }); // 地图 A：按幕的星球地表；静帧（只在参数变了 / 补间时画）

/** 数值参数（转场 / setParams 会补间的那些）。 */
const NUM = ['platA', 'winA', 'tide', 'post', 'dim'];

export function getGlobalStage() { const s = globalThis[KEY]; return s && !s.disposed ? s : null; }

/** 是否该用全局舞台：浏览器有 WebGL2、URL 没带 ?render=legacy。 */
export function unifiedWanted(doc) {
  const win = doc && doc.defaultView;
  if (!win || typeof win.WebGL2RenderingContext !== 'function') return false;
  try { if (/(?:^|[?&])render=legacy(?:&|$)/.test(String(win.location && win.location.search).slice(1))) return false; } catch (e) { /* 照常 */ }
  return true;
}

/** 取 / 建全局舞台（挂在 #app 最底层）。不可用时返回 null（调用方走旧画面）。 */
export function ensureGlobalStage(doc, o) {
  const cur = getGlobalStage();
  if (cur) return cur.ok ? cur : null;
  if (!unifiedWanted(doc)) return null;
  const root = (o && o.root) || doc.getElementById('app') || doc.body;
  const s = createGlobalStage(Object.assign({ root, doc }, o || {}));
  return s.ok ? s : null;
}

/* ───────── GL 小工具 ───────── */
function compileProgram(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(p, sh); gl.deleteShader(sh);
  }
  gl.linkProgram(p);
  return p;
}
function uniforms(gl, p) {
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
  return u;
}
function tex2D(gl, w, h, data, o) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  if (o && o.mip) gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, o && o.mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const wrap = o && o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}
function makeTarget(gl, w, h, mip) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  const levels = mip ? 1 + Math.floor(Math.log2(Math.max(w, h))) : 1;
  gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  gl.clearColor(0, 0, 0, 0); gl.disable(gl.SCISSOR_TEST); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex: t, fbo: f, w, h };
}
function dropTarget(gl, T) { if (!T) return; gl.deleteFramebuffer(T.fbo); gl.deleteTexture(T.tex); }

const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * @param {object} o
 *   root      #app（画布插成它的第一个孩子，铺满）
 *   doc, win  缺省 root.ownerDocument / defaultView
 *   tokens    { '--c-p1': … }（缺省 getComputedStyle 读 TOKEN_KEYS 一次）
 *   quality   'auto' | 'high' | 'mid' | 'low'（缺省 URL ?quality= → localStorage → auto）
 *   env       { now, raf, caf, setTimeout, clearTimeout }（单测）
 */
export function createGlobalStage(o) {
  if (getGlobalStage()) throw new Error('createGlobalStage：一页只能有一个全局舞台（用 getGlobalStage / ensureGlobalStage）');
  const root = o.root, doc = o.doc || (root && root.ownerDocument), win = o.win || (doc && doc.defaultView);
  const env = o.env || {};
  const perfNow = env.now || (() => globalThis.performance.now());
  const errs = () => (Array.isArray(globalThis.__errors) ? globalThis.__errors : null);
  const reported = new Set();
  function report(e) {
    const m = '[stage] ' + String((e && e.message) || e);
    const E = errs(); if (E) E.push(m);
    if (!reported.has(m)) { reported.add(m); if (typeof console !== 'undefined') console.error(m, e && e.stack ? e.stack : ''); }
  }

  const canvas = doc.createElement('canvas');
  canvas.className = 'ts-gstage';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:0;visibility:hidden';
  root.insertBefore(canvas, root.firstChild);

  const api = { ok: false, error: '', disposed: false, canvas };
  let gl = null;
  try { gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false }); } catch (e) { api.error = String(e); }
  if (!gl) { api.error = api.error || '浏览器不支持 WebGL2'; canvas.remove(); return api; }

  /* —— 状态 —— */
  const tide = getTide();
  const lights = createLights();
  /* GPU 特效层（特效规范 v1 §7）：粒子 / 拖尾 / 附着的批处理引擎；fx 模块经 api.vfx 发射，常驻状态（灼烧 / 星痕 / 易伤 / 虚弱）经 vfx.setUnit。 */
  const vfx = createVfx({ quality: 'high' });
  vfx.onAtlasReady = () => { if (vfx.hasStatus()) kick(); };   // 常驻附着的精灵要等图集：生成完补画一帧（省电 / 静止时不会自己重画，性能坑 108）
  let vfxGL = null, vfxTokK = '', vfxHidden = false, fireScheme = null;   // fireScheme：null = 令牌里的当前方案；'A' | 'B' | 'C' = 强制（特效小样的火焰配色切换）   // vfxHidden：量测用（同一帧画 / 不画特效层 A/B，含演员着色器里的常驻附着）
  /* 世界层 UI（世界层迁 GPU 2026-11-21）：血条、意图牌、伏星位、星痕层数、状态小标、跳字、刻环（world_ui.js）；
   * 画质 low / 上下文丢失 / 着色器没好 → 不画（setEnabled(false)），战斗模块据此切回 DOM 版。 */
  const wui = createWorldUI({ doc, report, color: cssColor, fonts: { num: cssVar('--font-num') || 'sans-serif', ui: cssVar('--font-ui') || 'sans-serif' } });
  let wuiGL = null, wuiHidden = false, wuiFrame = -1;
  const V = { pk: 1, rx: 0, ry: 0, rect: { x: 0, y: 0, w: DW, h: DH }, k: 1, dpr: 1, cw: 1, ch: 1 };   // 演员托管视图（actors/renderer 读）
  const VW = { ox: 0, oy: 0, kpx: 1, sx: 0, sy: 0 };                                                // 设计 → 画布像素（sx / sy = 震屏，设计 px）
  const S = {
    scene: 'none', def: sceneDef('none'), cur: Object.assign({}, sceneDef('none')), act: '1',
    t: 1.6, envT: -1, envDirty: true, still: getPowerSave(), active: true, reduced: false,
    quality: 'high', q: QUALITY.high, ready: false, lost: false,
    look: 'v1', boss: 0,                                                       // 战场精修（stage_look2.js）：look 'v1' 现状 / 'v2' 精修；boss = 首领战（虫洞门）
  };
  const tw = { on: false, t: 0, dur: 0, from: {}, to: {} };                    // 参数补间
  const warp = { on: false, w: 1, dur: 1.8, map: null, xf: [0, 0, 1, 1], gate: { x: 0, y: 0 }, pending: null };
  const layers = [];
  const decals = new Map();
  let tokens = o.tokens || null, rig = null, lutTex = null, noiseTex = null, dummyTex = null, mapTex = null;
  let followEl = null, followSel = null;
  const P = {};                                                                // 程序
  let vao = null, envT = null, sceneT = null, scratchT = null;
  let R = null;                                                                // mesh_rig 渲染器（同一上下文，演员部件用）
  const ST = { frames: 0, cost: 0, t0: 0, fps: 0, cpuMs: 0, envFrames: 0, last: 0 };
  const DBG = { envHold: false, noBloom: false, noPlatCache: false, fullActorFs: false };   // noPlatCache = 台面每帧现算（对照）；fullActorFs = 没有常驻附着的演员也用带 statusFx 的整体着色（对照）   // 量测拆账（debugFlags）：envHold = 环境层不重画（复用上一张）、noBloom = 后期不做泛光 mip

  function readTokens() {
    const out = {};
    try {
      const cs = win.getComputedStyle(doc.documentElement);
      for (const k of TOKEN_KEYS) { const v = String(cs.getPropertyValue(k) || '').trim(); if (v) out[k] = v; }
    } catch (e) { /* 拿不到就用色板兜底 */ }
    return out;
  }
  /** 世界层 UI 的令牌：CSS 变量原值 / 颜色 → [r, g, b, a]（每个令牌只读一次，world_ui 自己缓存）。 */
  function cssVar(name) {
    try { return String(win.getComputedStyle(doc.documentElement).getPropertyValue(name) || '').trim(); } catch (e) { return ''; }
  }
  function cssColor(name) {
    const t = cssVar(name);
    if (!t) return null;
    if (t === 'transparent') return [0, 0, 0, 0];
    let m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(t);
    if (m) { const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, m[2] ? parseInt(m[2], 16) / 255 : 1]; }
    m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(t);
    if (m) return [parseInt(m[1] + m[1], 16) / 255, parseInt(m[2] + m[2], 16) / 255, parseInt(m[3] + m[3], 16) / 255, 1];
    m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?/i.exec(t);
    if (m) { let a = m[4] == null ? 1 : parseFloat(m[4]); if (m[4] && m[4].endsWith('%')) a /= 100; return [+m[1] / 255, +m[2] / 255, +m[3] / 255, a]; }
    return null;
  }

  /** 特效色板用到的令牌（--ch-lutia-* / --ch-gunner-* / --fx-star-* …；只在换幕时读一次）。 */
  function readVfxTokens() {
    const out = Object.assign({}, tokens || {});
    try {
      const cs = win.getComputedStyle(doc.documentElement);
      for (const k in VFX_TOKEN_KEYS) { const n = VFX_TOKEN_KEYS[k], v = String(cs.getPropertyValue(n) || '').trim(); if (v) out[n] = v; }
      // 火焰配色方案（小样切换 / 制作人选定前的对比）：--fx-fire<方案>-1..4 覆盖 --fx-fire-1..4
      if (fireScheme) { const fk = fireTokenKeys(fireScheme); for (const k in fk) { const v = String(cs.getPropertyValue(fk[k]) || '').trim(); if (v) out[VFX_TOKEN_KEYS[k]] = v; } }
    } catch (e) { /* 用缺省色板 */ }
    return out;
  }

  /* —— 画质档 —— */
  function pickQuality() {
    let q = null;
    try { const m = /(?:^|[?&])quality=(high|mid|low|auto)(?:&|$)/.exec(String(win.location.search).slice(1)); if (m) q = m[1]; } catch (e) { /* */ }
    if (!q) { try { q = win.localStorage.getItem(QUALITY_KEY); } catch (e) { /* */ } }
    if (!QUALITY[q] && q !== 'auto') q = 'auto';
    return q;
  }
  function setQualityNow(q) {
    if (!QUALITY[q]) q = 'high';
    if (q === S.quality && envT) return;
    S.quality = q; S.q = QUALITY[q];
    vfx.setQuality(q);
    if (envT) { dropTarget(gl, envT); envT = null; }
    S.envDirty = true;
    wuiSync();
    kick();
  }
  /** 世界层 UI 画不画：着色器好了、上下文在、画质不是 low（low / 无 WebGL 回退 DOM 版）。 */
  function wuiSync() { wui.setEnabled(S.ready && !S.lost && S.quality !== 'low' && wuiGL !== false); }
  /** 自动选档：同一画面背靠背画 4 次环境（全分辨率）+ readPixels 同步，按每次耗时分档（性能工程/方法论 §7；自动化测试不降档）。 */
  function autoQuality() {
    if (win.navigator && win.navigator.webdriver) return 'high';
    try {
      ensureTargets(); setQualityNow('high'); ensureTargets(); applyAct();
      const px = new Uint8Array(4);
      renderEnv(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t0 = perfNow();
      for (let i = 0; i < 4; i++) renderEnv();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const ms = (perfNow() - t0) / 4;
      ST.autoMs = Math.round(ms * 100) / 100;
      return ms <= 1.5 ? 'high' : ms <= 4 ? 'mid' : 'low';
    } catch (e) { report(e); return 'mid'; }
  }

  /* —— 程序（KHR_parallel_shader_compile：不阻塞主线程，可用后再取 uniform 并预热） —— */
  const kpc = gl.getExtension('KHR_parallel_shader_compile');
  const SRC = { env: [VS_FULL, FS_ENV], copy: [VS_FULL, FS_COPY], decal: [VS_RECT, FS_DECAL], actor: [VS_RECT, FS_ACTOR], actorLite: [VS_RECT, FS_ACTOR_LITE], post: [VS_FULL, FS_POST], wui: [WUI_VS, WUI_FS] };   // wui：世界层 UI，和别的程序一起并行编译（不在第一场战斗的第一帧里同步编）
  let progs = null;
  function buildPrograms() {
    progs = {};
    for (const k in SRC) progs[k] = compileProgram(gl, SRC[k][0], SRC[k][1]);
    env2P = null; env2Bad = false;
    if (S.look === 'v2') env2Build();   // 地址栏要了精修：和别的程序一起并行编译（不等第一次用）
  }
  /* —— 战场精修 v2（stage_look2.js）：单独一个程序 FS_ENV2（FS_ENV 按锚点插入，缺省程序一个字不改，统一渲染坑 U1）；
   *    只在要用时编译；编译失败 = 回退现状（不报致命错误）。远中景 / 前景两张图按"尺寸 + 幕 + 首领"烘一次。 —— */
  let env2P = null, env2BP = null, env2Bad = false, l2B = null, l2F = null, l2Key = '';   // env2P 每帧程序、env2BP 烘焙 / 台面缓存程序
  const L2 = { bakes: 0, bakeMs: 0, rig: null };
  function env2Build() {
    if (env2P || env2Bad) return;
    try { env2P = compileProgram(gl, VS_FULL, buildEnv2(FS_ENV, 'frame')); env2BP = compileProgram(gl, VS_FULL, buildEnv2(FS_ENV, 'bake')); } catch (e) { env2Bad = true; report(e); }
  }
  /** 取 v2 程序（已链接好才返回）；没好 / 失败 → null。 */
  function env2() {
    if (P.env2) return P.env2;
    if (env2Bad || !S.ready) return null;
    env2Build();
    if (!env2P) return null;
    if (kpc && !(gl.getProgramParameter(env2P, kpc.COMPLETION_STATUS_KHR) && gl.getProgramParameter(env2BP, kpc.COMPLETION_STATUS_KHR))) { (env.setTimeout || setTimeout)(kick, 32); return null; }   // 并行编译还没完：这几帧先画现状
    for (const pr of [env2P, env2BP]) if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { env2Bad = true; report(new Error('战场精修 v2 着色器链接失败：' + gl.getProgramInfoLog(pr))); return null; }
    P.env2b = { p: env2BP, u: uniforms(gl, env2BP), actK: null };
    P.env2 = { p: env2P, u: uniforms(gl, env2P), actK: null };
    S.envDirty = true;
    return P.env2;
  }
  /** v2 此刻生效：要了 v2、画质不是 low、程序可用、战斗场景（低画质 / 失败 / 页面场景回退现状）。 */
  function look2On() { return S.look === 'v2' && S.quality !== 'low' && !env2Bad && !!P.env2 && S.def.platA > 0; }
  /** 烘远中景（模式 1）与前景（模式 2）两张图：环境 FBO 分辨率；键 = 尺寸 + 视图 + 幕 + 首领。程序已在用、uniform 已设好。 */
  function l2Bake(u) {
    gl.activeTexture(gl.TEXTURE0);   // makeTarget 会把新纹理绑在当前单元上：只许动 0 号（下面重绑噪声），不碰 2 号的地图快照
    if (!l2B || l2B.w !== envT.w || l2B.h !== envT.h) {
      dropTarget(gl, l2B); dropTarget(gl, l2F);
      l2B = makeTarget(gl, envT.w, envT.h, false); l2F = makeTarget(gl, envT.w, envT.h, false); l2Key = '';
    }
    const key = envT.w + 'x' + envT.h + '|' + VW.ox + '|' + VW.oy + '|' + VW.kpx + '|' + actKey(S.act) + '|' + S.boss;
    if (key === l2Key) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex); return; }
    l2Key = key;
    const t0 = perfNow();
    for (const U of [3, 4, 5]) { gl.activeTexture(gl.TEXTURE0 + U); gl.bindTexture(gl.TEXTURE_2D, dummyTex); }   // 画进 l2B / l2F 时不能同时绑在采样器上（反馈回路）
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    for (const [T, mode] of [[l2B, 1], [l2F, 2]]) { gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo); gl.uniform1f(u.uL2Mode, mode); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.uniform1f(u.uL2Mode, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, envT.fbo);
    L2.bakes++; L2.bakeMs = Math.round((perfNow() - t0) * 100) / 100;   // 提交耗时（GPU 异步，这里只是 CPU 侧）
  }
  function programsDone() {
    if (!kpc) return true;
    for (const k in progs) if (!gl.getProgramParameter(progs[k], kpc.COMPLETION_STATUS_KHR)) return false;
    return true;
  }
  function finishPrograms() {
    for (const k in progs) {
      const p = progs[k];
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('着色器 ' + k + ' 链接失败：' + gl.getProgramInfoLog(p));
      P[k] = { p, u: uniforms(gl, p) };
    }
    vao = gl.createVertexArray();
    noiseTex = tex2D(gl, 256, 256, makeNoise(256), { mip: true, repeat: true });
    dummyTex = tex2D(gl, 1, 1, new Uint8Array([0, 0, 0, 255]), {});
    lutTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, lutTex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    rig = null;
    S.ready = true;
    if (S.quality === 'auto' || pickQuality() === 'auto') setQualityNow(autoQuality()); else setQualityNow(pickQuality());
    warmUp();
    // 世界层 UI 的 GL 在加载期建好并真画一次（第一场战斗开场不再编译 / 建缓冲），常用字栅格化放到空闲时
    try { wuiGL = createWorldGL(gl, wui, P.wui.p); warmWorld(); } catch (e) { report(e); wuiGL = false; }
    for (const L of layers) if (L.prewarm) { try { L.prewarm(gl); } catch (e) { report(e); } }   // 世界层自带的程序（战斗填充等）也在加载期编好
    prewarmGlyphs();
    wuiSync();
  }
  function waitPrograms() {
    if (S.lost || api.disposed) return;
    if (programsDone()) { try { finishPrograms(); } catch (e) { api.error = String(e.message || e); report(e); return; } kick(); return; }
    (env.setTimeout || setTimeout)(waitPrograms, 16);
  }
  /** 每个程序真画一次（ANGLE 只有真画才生成 D3D 变体，性能工程/方法论 §6），视口 1×1，在加载期。 */
  function warmUp() {
    try {
      ensureTargets(); applyAct();
      gl.bindVertexArray(vao);
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, scratchT.fbo); gl.viewport(0, 0, 1, 1);
      gl.useProgram(P.env.p); gl.uniform1i(P.env.u.uNoise, 0); gl.uniform1i(P.env.u.uMap, 2); gl.uniform1i(P.env.u.uPlat0, 3); gl.uniform1i(P.env.u.uPlat1, 4);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dummyTex); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, dummyTex); gl.activeTexture(gl.TEXTURE0);
      gl.useProgram(P.post.p); gl.uniform1i(P.post.u.uScene, 0); gl.uniform1i(P.post.u.uLut, 1);   // 2D / 3D 采样器不能同一单元
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, lutTex); gl.activeTexture(gl.TEXTURE0);
      for (const k of ['env', 'copy', 'decal', 'actor', 'actorLite', 'post']) { const st = k === 'decal' || k === 'actor' || k === 'actorLite'; gl.useProgram(P[k].p); gl.drawArrays(st ? gl.TRIANGLE_STRIP : gl.TRIANGLES, 0, st ? 4 : 3); }
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } catch (e) { report(e); }
  }

  /* —— 视图：#app 的等比缩放（与控制器 / 局内舞台同一算法），只在 resize 时读布局 —— */
  function fit() {
    let vw = 0, vh = 0;
    try { const r = root.getBoundingClientRect(); vw = r.width; vh = r.height; } catch (e) { /* */ }
    if (!(vw > 0 && vh > 0)) { vw = win.innerWidth || DW; vh = win.innerHeight || DH; }
    const k = Math.min(vw / DW, vh / DH);
    const ox = Math.round((vw - DW * k) / 2), oy = Math.round((vh - DH * k) / 2);
    const dpr = Math.min(2, win.devicePixelRatio || 1);
    let q = dpr;
    if (vw * vh * q * q > MAX_PX) q = Math.sqrt(MAX_PX / (vw * vh));
    const cw = Math.max(16, Math.round(vw * q)), ch = Math.max(16, Math.round(vh * q));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    VW.ox = ox * (cw / vw); VW.oy = oy * (ch / vh); VW.kpx = k * (cw / vw);
    V.cw = cw; V.ch = ch; V.k = k; V.dpr = q; V.pk = VW.kpx;
    wui.atlas.setScale(VW.kpx);   // 世界层文字按设备像素栅格化（变了 > 2% 才整张重来）
    syncView();
    S.envDirty = true;
    kick();
  }
  function syncView() { V.rx = -VW.ox / VW.kpx - VW.sx; V.ry = -VW.oy / VW.kpx - VW.sy; }
  let rzT = 0;
  const onResize = () => { if (rzT) clearTimeout(rzT); rzT = setTimeout(() => { rzT = 0; fit(); }, 150); };

  function ensureTargets() {
    const cw = canvas.width, ch = canvas.height;
    if (!sceneT || sceneT.w !== cw || sceneT.h !== ch) {
      dropTarget(gl, sceneT); dropTarget(gl, scratchT);
      sceneT = makeTarget(gl, cw, ch, true);
      scratchT = makeTarget(gl, cw, ch, false);
      SC.w = 0;
      if (envT) { dropTarget(gl, envT); envT = null; }
    }
    const ew = Math.max(16, Math.round(cw * S.q.env)), eh = Math.max(16, Math.round(ch * S.q.env));
    if (!envT || envT.w !== ew || envT.h !== eh) {
      dropTarget(gl, envT); envT = makeTarget(gl, ew, eh, false); S.envDirty = true;
      dropTarget(gl, platT0); dropTarget(gl, platT1); platT0 = makeTarget(gl, ew, eh, false); platT1 = makeTarget(gl, ew, eh, false); platKey = '';
    }
  }
  /* 台面着色缓存（集显帧账 2026-11-21）：台面颜色只有星潮加亮会变，且对星潮强度线性 → 两张缓存（星潮 0 / 1，A = 台面覆盖），
   * 环境帧里台面带两次 texelFetch + mix 代替整段台面着色（集显中档约省 0.5 ms）。只在尺寸 / 缩放 / 换幕 / 填充开关变了时重建，不加循环。 */
  let platT0 = null, platT1 = null, platKey = '';
  function platCache(u, fill1) {
    const key = envT.w + 'x' + envT.h + '|' + VW.ox + '|' + VW.oy + '|' + VW.kpx + '|' + actKey(S.act) + '|' + fill1 + (look2On() ? '|v2|' + S.boss : '');
    if (key === platKey) return;
    platKey = key;
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dummyTex);   // 画缓存时不能同时把它绑在采样器上（反馈回路）
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, dummyTex);
    gl.uniform1f(u.uPlatC, 0);
    for (const [T, mode] of [[platT0, 1], [platT1, 2]]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo);
      gl.uniform1f(u.uPlatMode, mode);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.uniform1f(u.uPlatMode, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, envT.fbo);
    ST.platBuilds = (ST.platBuilds || 0) + 1;
  }

  /* —— 每幕色板 → uniform / LUT（只在换幕时） —— */
  function applyAct() {
    const k = actKey(S.act);
    if (rig && rig.key === k) { if (P.env2 && P.env2.actK !== k) { envActUniforms(P.env2, k); envActUniforms(P.env2b, k); } return; }
    if (!tokens) tokens = readTokens();
    rig = actRig(k, tokens);
    if (vfxTokK !== k) { vfxTokK = k; vfx.setPalette(paletteFromTokens(readVfxTokens(), parseColor)); }
    envActUniforms(P.env, k);
    if (P.env2) { envActUniforms(P.env2, k); envActUniforms(P.env2b, k); }
    gl.bindTexture(gl.TEXTURE_3D, lutTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);   // mesh_rig 传图后会留着"预乘"，3D 纹理不许
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 32, 32, 32, 0, gl.RGBA, gl.UNSIGNED_BYTE, makeLut(k, 32));
    S.envDirty = true;
  }
  /** 环境程序（现状 / v2 各一个）的本幕 uniform。 */
  function envActUniforms(E, k) {
    const u = E.u;
    gl.useProgram(E.p);
    for (const name in rig.env) if (u[name]) gl.uniform3fv(u[name], rig.env[name]);
    const pal = PALETTE.acts[k].pal;   // 窗里程序生成的星球：地点带、地点雾、地面、地面暗部
    gl.uniform3fv(u.cLoc, parseColor(pal.loc)); gl.uniform3fv(u.cLocFog, parseColor(pal.locFog));
    gl.uniform3fv(u.cGround, parseColor(pal.ground)); gl.uniform3fv(u.cGroundDark, parseColor(pal.groundDark));
    gl.uniform3fv(u.cVoid, rig.light.outCol);
    gl.uniform4f(u.uFold, rig.fold.bleed, rig.fold.wallAlpha, rig.fold.threadAlpha, rig.runtime.handDark);
    gl.uniform2f(u.uFL, rig.runtime.fogAlpha, rig.runtime.lightAlpha);
    gl.uniform1i(u.uNoise, 0); gl.uniform1i(u.uMap, 2); gl.uniform1i(u.uPlat0, 3); gl.uniform1i(u.uPlat1, 4);
    platKey = '';   // 换幕：台面缓存重建
    const pl = PLANS[PLAN];
    const nearY = Math.max(...pl.platform.poly.map((p) => p[1]));
    gl.uniform2f(u.uGate, FOLD.gate.x, FOLD.gate.y);
    gl.uniform1f(u.uSquash, FOLD.squash);
    gl.uniform4f(u.uWinG, FOLD.win.rx, FOLD.win.ry, FOLD.win.u, FOLD.win.v);
    gl.uniform1f(u.uWinV0, FOLD.win.v0);
    gl.uniform4f(u.uPlat, pl.horizonY, pl.platform.farY, nearY, FOLD.faceH);
    gl.uniform4f(u.uPlat2, FOLD.farBow, FOLD.depth, FOLD.fogY, FOLD.handY);
    if (u.uL2Tex) gl.uniform1i(u.uL2Tex, 5);
    if (u.uL2Mode) {                   // v2 烘焙程序：本幕的远中景 / 台面参数（stage_look2.js look2Params）
      const L = L2.rig = look2Params(k);
      for (const name in L.env) if (u[name]) gl.uniform3fv(u[name], L.env[name]);
      gl.uniform4fv(u.uL2K, L.K); gl.uniform1f(u.uL2Act, L.act); gl.uniform1i(u.uL2Tex, 5); gl.uniform1f(u.uL2Mode, 0);
      l2Key = '';
    }
    E.actK = k;
  }

  /* —— 帧 —— */
  const LP = new Float32Array(16), LC = new Float32Array(16);
  const pass = {
    gl: null, R: null, view: V, now: 0, dt: 0, tide, lights, scene: 'none', params: null, shadowTint: null,
    /** 设计坐标 → 画布像素（y 向下，含震屏），写进 out。 */
    toDev(x, y, out) { out.x = VW.ox + (x + VW.sx) * VW.kpx; out.y = VW.oy + (y + VW.sy) * VW.kpx; return out; },
    /** 往场景 FBO 上直接画 mesh_rig 网格（影子、无需整体着色的东西）。 */
    raw(fn) {
      if (!R || !R.ok) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneT.fbo);
      if (!R.begin(0, 0, sceneT.w, sceneT.h, true)) return;
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);   // 不写 alpha（alpha 只记演员覆盖）
      fn(R);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    },
    /** 一个演员：全部部件先合成进 scratch（drawFn(R) 画、返回设备像素包围盒），再整体着色进场景（美术坑 U3）。 */
    litActor(a, drawFn) { litActor(a, drawFn); },
  };
  const ABOX = new Float32Array(4), TMP = { x: 0, y: 0 }, TMP2 = { x: 0, y: 0 };
  let actA = 1;

  const SC = { x: 0, y: 0, w: 0, h: 0 };                 // scratch 里上一个演员用过、还没清的那块（下一个演员开画前清，省一次帧缓冲切换）
  function litActor(a, drawFn) {
    if (!R || !R.ok) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, scratchT.fbo);
    if (SC.w > 0) { gl.enable(gl.SCISSOR_TEST); gl.scissor(SC.x, SC.y, SC.w, SC.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); SC.w = 0; }
    if (!R.begin(0, 0, scratchT.w, scratchT.h, true)) return;
    const box = drawFn(R) || ABOX;
    if (!(box[2] > box[0] && box[3] > box[1])) return;
    const kp = VW.kpx, st = a.ref != null && !vfxHidden ? vfx.unitFx(a.ref) : null;
    // 常驻附着都落在剪影内（灼烧 v2 余烬热染 / 易伤 v2 冷紫内缘，2026-11-22）：着色范围四周只多留描边宽度，不再为火舌往上扩
    const pad = Math.ceil((st ? 10 : 6) * kp) + 2, padT = pad;
    const x0 = Math.max(0, Math.floor(box[0] - pad)), y0 = Math.max(0, Math.floor(box[1] - padT));
    const x1 = Math.min(scratchT.w, Math.ceil(box[2] + pad)), y1 = Math.min(scratchT.h, Math.ceil(box[3] + pad));
    if (x1 <= x0 || y1 <= y0) return;
    if (measureQ.size && measureQ.has(a)) measureNow(a, x0, y0, x1, y1);
    // —— 整体着色 → 场景 ——
    // 没有常驻附着（且不在自检）→ 用编掉 statusFx 的程序（FS_ACTOR_LITE，输出相同、少跑约 30 次采样）
    const full = DBG.fullActorFs || (st && st.burn + st.ignite + st.vuln + (st.frost || 0) + (st.frozen || 0) > 0) || (probeQ.size && probeQ.has(a));
    const L = a._look, A = full ? P.actor : P.actorLite, u = A.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneT.fbo);
    gl.viewport(0, 0, sceneT.w, sceneT.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(A.p); gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, scratchT.tex);
    gl.uniform4f(u.uRect, x0, y0, x1 - x0, y1 - y0);
    const fx = L.x, fy = L.y, s = L.s || 1, figH = (L.figH || 200) * s;
    // 头部中心：头顶锚点往下 0.3 个"头顶 → 胸口"
    let hx = fx, hy = fy - figH * 0.82;
    if (a.getAnchor && a.getAnchor('head', TMP) && a.getAnchor('chest', TMP2)) { hx = TMP.x + (TMP2.x - TMP.x) * 0.3; hy = TMP.y + (TMP2.y - TMP.y) * 0.3; }
    const cy = fy - figH * 0.55;
    pass.toDev(hx, hy, TMP);
    gl.uniform2f(u.uHeadC, TMP.x, TMP.y);
    gl.uniform1f(u.uHeadR, figH * 0.2 * kp);
    gl.uniform1f(u.uFootY, VW.oy + (fy + VW.sy) * kp);
    gl.uniform1f(u.uPk, kp);
    // 光从隙口来：轮廓光落在朝隙口的一侧
    let lx = FOLD.gate.x - fx, ly = FOLD.gate.y - cy; const ln = Math.hypot(lx, ly) || 1; lx /= ln; ly /= ln;
    gl.uniform2f(u.uRimDir, lx * 2.5 * kp, ly * 2.5 * kp);
    const pulse = tide.active ? tide.at(foldDist(fx, cy)) : 0;
    const near2 = look2On() && L2.rig ? 1 + L2.rig.rimNear * Math.exp(-Math.hypot(fx - FOLD.gate.x, (cy - FOLD.gate.y) / FOLD.squash) / 650) : 1;   // 精修：离隙口越近轮廓光越强
    gl.uniform1f(u.uRimK, (tide.active ? 0.34 + 0.8 * pulse : 0.45) * S.cur.post * near2);
    const soul = L.downK || 0;
    gl.uniform1f(u.uSoul, soul);
    gl.uniform1f(u.uOutW, (1.4 + 1.8 * soul) * kp);
    gl.uniform1f(u.uFogK, 0.09 * sstep(620, 470, fy));      // 后排轻雾；前排几乎没有（头部再保护 60%）
    gl.uniform1f(u.uAmbK, S.cur.post > 0.5 ? 1 : 0.6);
    gl.uniform1f(u.uFade, actA);
    if (st && u.uStatGeo) gl.uniform4f(u.uStatGeo, VW.oy + (fy + VW.sy) * kp, figH * kp, TMP.x, TMP.y);   // 常驻附着几何：脚底 y、身高、头部中心（设备像素；TMP = 上面 toDev 过的头部中心）——灼烧从下往上染、易伤从上往下、头部都不画
    if (st) {
      const uBurn = vfx.look === 'v3' && (st.burn > 0 || st.ignite > 0) ? 2 + st.burn : st.burn;
      gl.uniform4f(u.uStat, uBurn, st.ignite, st.vuln, st.weak);
      if (u.uIceStat) gl.uniform2f(u.uIceStat, st.frost || 0, st.frozen || 0);
      gl.uniform1f(u.uStatT, st.t); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, noiseTex); gl.activeTexture(gl.TEXTURE0);
    } else {
      gl.uniform4f(u.uStat, 0, 0, 0, 0);
      if (u.uIceStat) gl.uniform2f(u.uIceStat, 0, 0);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (probeQ.size && probeQ.has(a)) probeNow(a, x0, y0, x1, y1, st, kp);
    SC.x = x0; SC.y = scratchT.h - y1; SC.w = x1 - x0; SC.h = y1 - y0;   // 记下这块，下一个演员（或下一帧）开画前清
  }

  /* 自检（tools/scenarios/burn_edges.mjs，战斗视觉岗 2026-11-21）：probeActor(a, cb) 登记后，下一次画这个演员时把同一套整体着色单独画进透明 FBO 读回——
   * on = 带常驻附着（灼烧边缘火）、off = 同一帧不带附着、sil = scratch 剪影 α；外加着色矩形（设备像素）、火舌高度。只在自检时建 / 删一块 FBO，平时零开销。 */
  const probeQ = new Map();
  function probeNow(a, x0, y0, x1, y1, st, kp) {
    const cb = probeQ.get(a); probeQ.delete(a);
    let T = null;
    try {
      const w = x1 - x0, h = y1 - y0, u = P.actor.u, ry = sceneT.h - y1;
      T = makeTarget(gl, sceneT.w, sceneT.h, false);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, scratchT.tex);   // makeTarget 把新纹理绑在了 0 号单元上：换回 scratch（否则自己读自己）
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo);
      gl.viewport(0, 0, sceneT.w, sceneT.h);
      gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const read = () => { const b = new Uint8Array(w * h * 4); gl.readPixels(x0, ry, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const on = read();
      gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform4f(u.uStat, 0, 0, 0, 0); if (u.uIceStat) gl.uniform2f(u.uIceStat, 0, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const off = read();
      gl.bindFramebuffer(gl.FRAMEBUFFER, scratchT.fbo);
      const sil = read();
      cb({ rect: [x0, y0, x1, y1], w, h, kp, fireH: 0, burn: st ? st.burn : 0, ignite: st ? st.ignite : 0, vuln: st ? st.vuln : 0, on, off, sil });   // fireH：灼烧 v2 剪影外不冒火 = 0（旧口径留着字段，自检脚本照用）
    } catch (e) { try { cb(null, e); } catch (e2) { /* */ } }
    if (T) dropTarget(gl, T);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneT.fbo);
    gl.viewport(0, 0, sceneT.w, sceneT.h);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /* 量演员实际轮廓（主页排版用，src/menu/home_actors.js）：measureActor(a, cb) 登记后，下一次画这个演员时从 scratch 读一次这块的 α，
   * 回调实际不透明像素的包围盒 [x0, y0, x1, y1]（设备像素，y 向下）与逐行左右端 rows。只在排版那半秒里用，平时零开销。 */
  const measureQ = new Map();
  function measureNow(a, x0, y0, x1, y1) {
    const cb = measureQ.get(a); measureQ.delete(a);
    try {
      const w = x1 - x0, h = y1 - y0, buf = new Uint8Array(w * h * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, scratchT.fbo);
      gl.readPixels(x0, scratchT.h - y1, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      let tx0 = w, ty0 = h, tx1 = -1, ty1 = -1;
      const rows = [];                                     // 每行的实际左右端 [y, xMin, xMax]（设备像素）：调用方可按真实剪影算到某点的距离
      for (let yy = 0; yy < h; yy++) {
        let rx0 = -1, rx1 = -1;
        for (let xx = 0, o = yy * w * 4 + 3; xx < w; xx++, o += 4) if (buf[o] > 0) { if (rx0 < 0) rx0 = xx; rx1 = xx; }
        if (rx0 < 0) continue;
        if (rx0 < tx0) tx0 = rx0; if (rx1 > tx1) tx1 = rx1; if (yy < ty0) ty0 = yy; if (yy > ty1) ty1 = yy;
        rows.push([y1 - 1 - yy, x0 + rx0, x0 + rx1 + 1]);
      }
      cb(tx1 >= 0 ? [x0 + tx0, y1 - 1 - ty1, x0 + tx1 + 1, y1 - ty0] : null, rows);
    } catch (e) { try { cb(null); } catch (e2) { /* */ } }
  }

  function actorFrameUniforms() { actorUniforms(P.actor); actorUniforms(P.actorLite); }
  function actorUniforms(A) {
    const u = A.u;
    gl.useProgram(A.p);
    gl.uniform1i(u.uScratch, 0);
    gl.uniform2f(u.uRes, sceneT.w, sceneT.h);
    const L = rig.light;
    gl.uniform3fv(u.uAmb, L.amb); gl.uniform3fv(u.uShadowN, L.shadowN); gl.uniform3fv(u.uRimCol, L.rim);
    gl.uniform3fv(u.uFogCol, L.fog); gl.uniform3fv(u.uOutCol, L.outCol); gl.uniform3fv(u.uBounce, L.bounce); gl.uniform3fv(u.uSoulCol, L.soul);
    if (look2On() && L2.rig) { gl.uniform3fv(u.uRimCol, L2.rig.rim); gl.uniform3fv(u.uBounce, L2.rig.bounce); }   // 精修：轮廓光 = 隙口光色；台面反光更亮、带隙口光
    gl.uniform1f(u.uProtect, 1); gl.uniform1f(u.uSatKeep, 0.92);
    const kp = VW.kpx;
    for (let i = 0; i < 4; i++) {
      const o = i * 4;
      LP[o] = VW.ox + (lights.pos[o] + VW.sx) * kp; LP[o + 1] = VW.oy + (lights.pos[o + 1] + VW.sy) * kp;
      LP[o + 2] = lights.pos[o + 2] * kp; LP[o + 3] = lights.pos[o + 3];
      LC[o] = lights.col[o]; LC[o + 1] = lights.col[o + 1]; LC[o + 2] = lights.col[o + 2]; LC[o + 3] = 0;
    }
    gl.uniform4fv(u.uLPos, LP); gl.uniform4fv(u.uLCol, LC);
    // 常驻附着的颜色 / 噪声单元 / 像素比 / 采样档（画质：高 8、中 6、低 4 个火舌采样）
    const vp = vfx.palette;
    gl.uniform1i(u.uNoise, 2); gl.uniform1f(u.uStatPx, kp); gl.uniform1f(u.uStatN, S.quality === 'low' ? 4 : S.quality === 'mid' ? 6 : 8);
    gl.uniform3fv(u.uFire1, vp.fire1); gl.uniform3fv(u.uFire2, vp.fire2); gl.uniform3fv(u.uFire3, vp.fire3); if (u.uFire4) gl.uniform3fv(u.uFire4, vp.fire4 || vp.fire3); gl.uniform3fv(u.uVulnCol, vp.vuln);
    if (u.uIce1) gl.uniform3fv(u.uIce1, vp.ice1); if (u.uIce2) gl.uniform3fv(u.uIce2, vp.ice2); if (u.uIce3) gl.uniform3fv(u.uIce3, vp.ice3);
  }

  /* —— 页面场景程序（home = sky、page = veil、astro = 每幕一个）：首次用到时编译（setScene / 换幕时，不在稳定帧里）；色板按幕上传一次 —— */
  const PG = {};
  function pageKey() { const d = S.def; return d && d.prog ? (d.prog === 'astro' ? 'astro' + actKey(S.act) : d.prog) : null; }
  function pageProg() {
    const key = pageKey(); if (!key || !S.ready) return null;
    let pr = PG[key];
    if (!pr) {
      const p = compileProgram(gl, VS_FULL, key === 'sky' ? FS_SKY : key === 'veil' ? FS_VEIL : fsAstro(+key.slice(5)));
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { report(new Error('页面场景着色器 ' + key + ' 链接失败：' + gl.getProgramInfoLog(p))); PG[key] = { bad: true }; return null; }
      pr = PG[key] = { p, u: uniforms(gl, p), act: null };
    }
    if (pr.bad) return null;
    const k = actKey(S.act);
    if (pr.act !== k && rig) {
      gl.useProgram(pr.p);
      for (const name in rig.env) if (pr.u[name]) gl.uniform3fv(pr.u[name], rig.env[name]);
      const pal = PALETTE.acts[k].pal, set = (n, v) => { if (pr.u[n]) gl.uniform3fv(pr.u[n], parseColor(v)); };
      set('cGround', pal.ground); set('cGroundDk', pal.groundDark); set('cLoc', pal.loc); set('cLocFog', pal.locFog); set('cGateIn', '#404561');
      if (pr.u.uNoise) gl.uniform1i(pr.u.uNoise, 0);
      pr.act = k;
    }
    return pr;
  }
  function renderPage() {
    const pr = pageProg(); if (!pr) return false;
    const u = pr.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, envT.fbo);
    gl.viewport(0, 0, envT.w, envT.h);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.useProgram(pr.p); gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    const sc = envT.w / sceneT.w;
    gl.uniform2f(u.uRes, envT.w, envT.h);
    gl.uniform3f(u.uXf, VW.ox * sc, VW.oy * sc, VW.kpx * sc);
    if (u.uT) gl.uniform1f(u.uT, S.t);
    if (u.uTideR) gl.uniform1f(u.uTideR, tide.active ? tide.radius : -9999);
    if (u.uTideK) gl.uniform1f(u.uTideK, tide.active ? S.cur.tide : 0);
    pageUniforms(gl, u, S.cur, S.t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ST.envFrames++;
    return true;
  }

  function renderEnv() {
    if (S.def.prog && !warp.on && renderPage()) return;
    const v2 = S.look === 'v2' && S.quality !== 'low' && S.def.platA > 0 && !!env2();   // 精修只在战斗场景（有平台的场景）
    const E = v2 ? P.env2 : P.env, u = E.u, c = S.cur;
    if (v2) applyAct();
    gl.bindFramebuffer(gl.FRAMEBUFFER, envT.fbo);
    gl.viewport(0, 0, envT.w, envT.h);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.useProgram(E.p); gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, mapTex || dummyTex);
    const sc = envT.w / sceneT.w;
    gl.uniform2f(u.uRes, envT.w, envT.h);
    gl.uniform3f(u.uXf, VW.ox * sc, VW.oy * sc, VW.kpx * sc);
    // 跃迁
    const w = warp.on ? warp.w : 1, inW = warp.on;
    const suck = inW ? sstep(0.04, 0.6, w) : 1, mapA = inW && mapTex ? 1 - sstep(0.62, 0.7, w) : 0;
    const bump = inW ? Math.exp(-Math.pow((w - 0.5) / 0.16, 2)) : 0;
    const flash = inW ? Math.exp(-Math.pow((w - 0.6) / 0.035, 2)) * 0.35 : 0;
    const platA = c.platA * (inW ? sstep(0.55, 0.85, w) : 1), winA = c.winA * (inW ? sstep(0.42, 0.72, w) : 1);
    gl.uniform1f(u.uT, S.t);
    gl.uniform1f(u.uFlow, S.t * (1 + 10 * bump) + bump * 3);
    gl.uniform1f(u.uStreak, bump * 4);
    gl.uniform1f(u.uTideR, tide.active ? tide.radius : -9999); gl.uniform1f(u.uTideK, tide.active ? c.tide : 0);
    gl.uniform1f(u.uPlatA, platA); gl.uniform1f(u.uWinA, winA); gl.uniform1f(u.uFlash, flash);
    gl.uniform1f(u.uSuck, suck); gl.uniform1f(u.uMapA, mapA);
    gl.uniform4f(u.uMapXf, warp.xf[0], warp.xf[1], warp.xf[2], warp.xf[3]);
    gl.uniform2f(u.uGateMap, warp.gate.x, warp.gate.y);
    const fill1 = c.fill1 == null ? 1 : +c.fill1;
    if (u.uFill1) gl.uniform1f(u.uFill1, fill1);   // 战斗填充 ①（缺省开；setParams({ fill1: 0 }) = 原来的细金环线，对照 / 量代价）
    const useCache = !DBG.noPlatCache && platA > 0;
    if (v2) {   // 精修：远中景 / 前景按"尺寸 + 幕 + 首领"烘一次、台面缓存带 v2 受光与材质——都用烘焙程序；帧里的程序只 texelFetch
      const B = P.env2b, bu = B.u;
      gl.useProgram(B.p);
      gl.uniform2f(bu.uRes, envT.w, envT.h); gl.uniform3f(bu.uXf, VW.ox * sc, VW.oy * sc, VW.kpx * sc);
      gl.uniform1f(bu.uFill1, fill1); gl.uniform1f(bu.uL2Boss, S.boss);
      l2Bake(bu);
      if (useCache) platCache(bu, fill1);
      gl.useProgram(E.p);
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, l2B.tex); gl.activeTexture(gl.TEXTURE0);
    }
    if (useCache) platCache(u, fill1);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, useCache ? platT0.tex : dummyTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, useCache ? platT1.tex : dummyTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(u.uPlatC, useCache ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ST.envFrames++;
  }

  /** 特效重拍：稀有收尾的屏幕级量在播（闪光 / 光条 / 推镜 / 暗场），或特效元素很多（中档 > 160、低档 > 100）。 */
  function fxHeavy() {
    // 量测时 debugVfx 不画特效层也照样按特效状态判（A / B 两边环境都停，特效层增量才可比）
    const f = vfx.screenFx;
    if (f && f.active) return true;
    if (!vfx.busy()) return false;
    const c = vfx.counts;
    return !!c && c.live > (S.quality === 'low' ? 100 : 160);
  }
  function render(now) {
    if (!S.ready || S.lost || gl.isContextLost()) return;
    const t0 = perfNow();
    ensureTargets();
    applyAct();
    if (!R) { R = createMeshGL({ canvas, gl, fixedSize: true }); pass.R = R; pass.gl = gl; for (const L of layers) if (L.restored) { try { L.restored(); } catch (e) { report(e); } } }
    lights.sample(now);
    pass.now = now; pass.scene = S.scene; pass.params = S.cur; pass.shadowTint = rig.light.shadowCol; pass.amb = rig.light.amb;
    actA = warp.on ? sstep(0.7, 0.95, warp.w) : 1;
    // ① 环境
    // 按时间到点的重画（星潮 / 星丝流动）在"特效重拍"里先停（中低档）：稀有收尾的闪光 / 推镜 / 暗场那几帧环境沿用上一张，
    // 省掉整张环境（集显约 2.4 ms）；参数变了、转场、窗口变了（envDirty）照常重画。高画质不停。（第一幕帧账 2026-11-21）
    const timeDue = S.t - S.envT >= ENV_DT - 1e-4 || S.benchDue;
    S.benchDue = false;
    const fxHold = timeDue && !S.envDirty && !warp.on && S.envT >= 0 && S.quality !== 'high' && fxHeavy();
    if (!DBG.envHold && !fxHold && (S.envDirty || warp.on || timeDue || S.envT < 0)) {
      renderEnv(); S.envT = S.t; S.envDirty = false;
    }
    ST.envHeld = (ST.envHeld || 0) + (fxHold ? 1 : 0);
    // ② 场景：环境（带震屏）→ 贴花 → 世界层
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneT.fbo);
    gl.viewport(0, 0, sceneT.w, sceneT.h);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindVertexArray(vao);
    gl.useProgram(P.copy.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, envT.tex);
    gl.uniform1i(P.copy.u.uSrc, 0);
    gl.uniform2f(P.copy.u.uRes, sceneT.w, sceneT.h);
    gl.uniform2f(P.copy.u.uShift, VW.sx * VW.kpx, -VW.sy * VW.kpx);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawDecals(now);
    if (actA > 0.001) {
      actorFrameUniforms();
      // 世界层按 order 画进场景（吃后期）：under 地面（刻环、伏星位）→ actors 演员 → over 空中（悬牌、凝视线、星芒）
      pass.target = 'scene';
      for (let i = 0; i < layers.length; i++) {
        const L = layers[i];
        if (!layerOn(L) || L.hiddenForDebug || L.order === 'read') continue;
        try { L.draw(pass); } catch (e) { report(e); }
      }
    }
    // ③ 后期 → 画布
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneT.tex);
    const post = S.cur.post > 0.5;
    const bloomOn = post && S.q.bloom && !DBG.noBloom;
    if (bloomOn) gl.generateMipmap(gl.TEXTURE_2D);
    const Q = P.post, pu = Q.u;
    gl.useProgram(Q.p);
    gl.uniform1i(pu.uScene, 0); gl.uniform1i(pu.uLut, 1);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, lutTex);
    gl.uniform2f(pu.uRes, canvas.width, canvas.height);
    gl.uniform1f(pu.uPost, post ? 1 : 0);
    gl.uniform1f(pu.uBloom, bloomOn ? 1 : 0);
    gl.uniform1f(pu.uGrain, S.q.grain ? 1 : 0);
    gl.uniform1f(pu.uSeed, S.still ? 1 : ST.frames % 64);
    gl.uniform1f(pu.uActorLut, 0.35);
    gl.uniform1f(pu.uDim, S.cur.dim);
    gl.uniform3fv(pu.uVigCol, rig.light.vig);
    screenFxUniforms(pu);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 读数层（order 'read'：血条、数字等生死信息）在后期之后直接画到画布上：不吃 LUT / 暗角 / 颗粒（UI 动效统一 §5.1）
    if (hasRead && actA > 0.001) {
      pass.target = 'screen';
      for (let i = 0; i < layers.length; i++) {
        const L = layers[i];
        if (!layerOn(L) || L.hiddenForDebug || L.order !== 'read') continue;
        try { L.draw(pass); } catch (e) { report(e); }
      }
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
    // 统计
    const t1 = perfNow();
    ST.frames++; ST.cost += t1 - t0;
    if (!ST.t0) ST.t0 = t1;
    if (t1 - ST.t0 >= 1000) { ST.fps = (ST.frames - (ST.f0 || 0)) * 1000 / (t1 - ST.t0); ST.cpuMs = ST.cost / Math.max(1, ST.frames - (ST.f0 || 0)); ST.f0 = ST.frames; ST.cost = 0; ST.t0 = t1; }
  }

  /** 特效的屏幕级瞬时量（稀有卡收尾：闪光、横向光条、推镜、暗场；罕见：泛光脉冲）→ 后期 uniform（设计坐标 → 画布 uv）。 */
  function screenFxUniforms(pu) {
    const f = vfx.screenFx, cw = canvas.width, ch = canvas.height, kp = VW.kpx;
    const ux = (x) => (VW.ox + (x + VW.sx) * kp) / cw, uy = (y) => 1 - (VW.oy + (y + VW.sy) * kp) / ch;
    gl.uniform4f(pu.uZoom, ux(f.zx), uy(f.zy), f.zk, 0);
    gl.uniform4f(pu.uSfx, ux(f.fx), uy(f.fy), f.fr * kp / ch, f.fk * 0.22);
    gl.uniform3fv(pu.uSfxC, f.fc);
    gl.uniform4f(pu.uStreak, ux(f.sx), uy(f.sy), f.sk * 0.5, f.dim);
    gl.uniform3fv(pu.uStreakC, f.sc);
    gl.uniform1f(pu.uBloomK, f.bloom);
    syncZoomDom(f);
  }
  /** 推镜时 #ts-world（DOM 世界层：血条、意图牌…）跟着同一个中心 / 倍率缩放（CSS scale 属性，和震屏的 transform 动画互不覆盖）；值变才写。 */
  let zoomK = 1, zoomEl = null;
  function syncZoomDom(f) {
    const k = Math.round(f.zk * 1000) / 1000;
    if (k === zoomK) return;
    zoomK = k;
    if (!zoomEl || !zoomEl.isConnected) zoomEl = doc.querySelector('#ts-world');
    if (!zoomEl) return;
    if (k === 1) { zoomEl.style.removeProperty('scale'); zoomEl.style.removeProperty('transform-origin'); return; }
    zoomEl.style.transformOrigin = Math.round(f.zx) + 'px ' + Math.round(f.zy) + 'px';
    zoomEl.style.scale = String(k);
  }

  function drawDecals(now) {
    if (!decals.size && !lights.count) return;
    const D = P.decal, u = D.u;
    gl.useProgram(D.p); gl.bindVertexArray(vao);
    gl.uniform2f(u.uRes, sceneT.w, sceneT.h);
    gl.enable(gl.BLEND);
    const kp = VW.kpx;
    // 本机光圈等（普通混合，不写 alpha）
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    for (const d of decals.values()) {
      if (d.scenes && d.scenes.indexOf(S.scene) < 0) continue;
      const cx = VW.ox + (d.x + VW.sx) * kp, cy = VW.oy + (d.y + VW.sy) * kp, rx = d.rx * kp, ry = d.ry * kp;
      gl.uniform4f(u.uRect, cx - rx, cy - ry, rx * 2, ry * 2);
      gl.uniform1f(u.uKind, d.kind === 'glow' ? 1 : 0);
      gl.uniform1f(u.uLine, d.line || 0.06);
      gl.uniform4f(u.uCol, d.color[0], d.color[1], d.color[2], (d.a == null ? 1 : d.a) * actA);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // 点光在地面上的光斑（叠加）
    if (lights.count && S.cur.platA > 0.01) {
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.uniform1f(u.uKind, 1);
      for (let i = 0; i < 4; i++) {
        const o = i * 4, lv = lights.pos[o + 3];
        if (lv <= 0) continue;
        const r = lights.pos[o + 2], gy = lights.gy[i];
        const cx = VW.ox + (lights.pos[o] + VW.sx) * kp, cy = VW.oy + (gy + VW.sy) * kp;
        gl.uniform4f(u.uRect, cx - r * 1.1 * kp, cy - r * 0.34 * kp, r * 2.2 * kp, r * 0.68 * kp);
        gl.uniform4f(u.uCol, lights.col[o], lights.col[o + 1], lights.col[o + 2], lv * 0.42 * S.cur.platA);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.BLEND);
  }

  /* —— 震屏跟随：只在忙帧里查（震屏只出现在动作里），读 DOM 上那段 WAAPI 当前的位移 —— */
  const shakeIn = { on: false, x: 0, y: 0 };            // 导演直接给的震屏（setShake）；没给时跟随 DOM 上的震屏动画
  function follow(busy) {
    VW.sx = 0; VW.sy = 0;
    if (shakeIn.on) { VW.sx = shakeIn.x; VW.sy = shakeIn.y; syncView(); return; }
    const sel = S.def.follow;
    if (!sel || !busy) { syncView(); return; }
    if (followSel !== sel) { followSel = sel; followEl = doc.querySelector(sel); }
    const el = followEl;
    if (el && el.getAnimations && el.getAnimations().length) {
      const m = /matrix\(([^)]+)\)/.exec(win.getComputedStyle(el).transform || '');
      if (m) { const v = m[1].split(','); VW.sx = +v[4] || 0; VW.sy = +v[5] || 0; }
    }
    syncView();
  }

  /* —— 循环 —— */
  function layerOn(L) { return !L.debugOff && (!L.scenes || L.scenes.indexOf(S.scene) >= 0); }   // debugOff：量测拆账（debugLayer）时整层不推进、不画、不算忙
  function busyNow(now) {
    if (warp.on || tw.on) return true;
    if (lights.alive(now)) return true;
    for (let i = 0; i < layers.length; i++) { const L = layers[i]; if (layerOn(L) && L.busy && L.busy()) return true; }
    return false;
  }
  function wantFps() {
    if (api.disposed || !S.active || S.lost || !S.def.draw || (doc && doc.hidden)) return 0;
    const now = perfNow();
    if (busyNow(now)) return S.def.fpsMax ? Math.min(FPS_ACT, S.def.fpsMax) : FPS_ACT;   // fpsMax：场景帧率上限（主页 = 30：主页演员的眨眼 / 动作也不升到 60）
    let f = 0;
    for (let i = 0; i < layers.length; i++) { const L = layers[i]; if (layerOn(L) && L.wantFps) f = Math.max(f, L.wantFps() || 0); }
    if (!S.still && !S.reduced && S.def.fps) f = Math.max(f, S.def.fps);
    return Math.min(f, FPS_IDLE);
  }
  function onFrame(dt) {
    const now = perfNow();
    const still = S.still || S.reduced;
    if (!still) S.t += dt;
    // 转场 / 补间
    if (warp.on) { warp.w = Math.min(1, warp.w + dt / warp.dur); if (warp.w >= 1) { warp.on = false; S.envDirty = true; } }
    if (tw.on) {
      tw.t = Math.min(1, tw.t + dt / Math.max(0.001, tw.dur));
      const e = sstep(0, 1, tw.t);
      for (const k of NUM) S.cur[k] = tw.from[k] + (tw.to[k] - tw.from[k]) * e;
      S.envDirty = true;
      if (tw.t >= 1) tw.on = false;
    }
    tide.advance(still ? 0 : dt, !still && !warp.on && S.cur.tide > 0.01 && S.def.draw);
    const busy = busyNow(now);
    follow(busy);
    for (let i = 0; i < layers.length; i++) {
      const L = layers[i];
      if (!layerOn(L) || !L.update) continue;
      try { L.update(dt); } catch (e) { report(e); }
    }
    if (S.def.draw) render(now);
  }
  const loop = createLoop({
    onFrame, wantFps, syncToDisplay: () => !S.def.fpsMax, onError: report,   // 有帧率上限的场景（主页）用计时器排槽：30fps 是确定的（显示刷新 32Hz 的无头环境里按刷新挑帧会画到 32）
    env: { now: env.now, raf: env.raf, caf: env.caf, setTimeout: env.setTimeout, clearTimeout: env.clearTimeout },
  });
  // 有帧率上限的场景（主页 fpsMax 30）：循环已在跑时不插帧（loop.kick 会把下一帧提前到「现在」，演员的眨眼 / 表情 kick 会把 30fps 顶到 31–33），改由下一个排好的帧带上
  function kick() { if (!api.disposed && S.active && S.def.draw && !(doc && doc.hidden) && !S.lost) { if (S.def.fpsMax && loop.running) return; loop.kick(); } }

  /* —— 场景切换 —— */
  function showCanvas(on) {
    const v = on ? 'visible' : 'hidden';
    if (canvas.style.visibility !== v) canvas.style.visibility = v;
    if (on) root.setAttribute('data-gstage', S.scene); else root.removeAttribute('data-gstage');
  }
  /**
   * 切场景。params 覆盖场景缺省（act 等）；opts.transition：'cut'（缺省）| 'fade'（数值参数补间 opts.dur 秒）| 'warp'（以舞台快照起跃，opts.from 可提供 gate）。
   */
  function setScene(id, params, opts) {
    const def = SCENES.get(id);
    if (!def) throw new Error('setScene：没有场景 ' + id + '（先 registerScene）');
    opts = opts || {};
    const prevDraw = S.def.draw;
    const target = Object.assign({}, def, params || {});
    if (params && params.act != null) S.act = String(params.act);
    else if (def.act && id !== S.scene) S.act = String(target.act);
    const same = id === S.scene;
    S.scene = id; S.def = def;
    if (!def.draw) { S.cur = Object.assign({}, target); tw.on = false; warp.on = false; loop.stop(); showCanvas(false); return; }
    const tr = opts.transition || 'cut';
    if (tr === 'fade' && prevDraw && !same) {
      tw.on = true; tw.t = 0; tw.dur = opts.dur > 0 ? +opts.dur : 0.6;
      for (const k of NUM) { tw.from[k] = S.cur[k]; tw.to[k] = target[k]; }
      S.cur = Object.assign({}, target); for (const k of NUM) S.cur[k] = tw.from[k];
    } else {
      if (!same || params) { tw.on = false; S.cur = Object.assign({}, target); }
    }
    if (tr === 'warp') startWarp(opts);
    S.envDirty = true;
    showCanvas(true);
    kick();
  }
  /** 改当前场景的参数（数值参数可补间：opts.dur 秒）。act 变了立即换色板。 */
  function setParams(p, opts) {
    p = p || {};
    if (p.act != null) S.act = String(p.act);
    const dur = opts && opts.dur > 0 ? +opts.dur : 0;
    let any = false;
    for (const k of NUM) if (p[k] != null) any = true;
    if (any && dur > 0) {
      tw.on = true; tw.t = 0; tw.dur = dur;
      for (const k of NUM) { tw.from[k] = S.cur[k]; tw.to[k] = p[k] != null ? +p[k] : S.cur[k]; }
    } else for (const k of NUM) if (p[k] != null) S.cur[k] = +p[k];
    for (const k in p) if (NUM.indexOf(k) < 0 && k !== 'act' && k !== 'winTex') S.cur[k] = p[k];   // 页面场景的非数值参数（pan / zoom / curP / dial …）原样保存
    S.envDirty = true;
    kick();
  }

  /* —— 跃迁（地图 → 战斗）：地图贴图绕被点的节点旋入虫洞，中心移到隙口；中段星丝流速暴涨、一次闪光；平台、窗、演员依次出现 —— */
  function startWarp(opts) {
    const f = opts.from || {};
    warp.dur = opts.dur > 0 ? +opts.dur : 1.8;
    warp.gate = f.gate && Number.isFinite(f.gate.x) ? { x: +f.gate.x, y: +f.gate.y } : { x: FOLD.gate.x, y: FOLD.gate.y };
    warp.xf = [0, 0, 1 / DW, 1 / DH];
    warp.w = 0; warp.on = true;
    // 起始画面一律取全局舞台的当前画面（地图 A 的程序星球地表，页面落地 v1）；不再接受图片 url（旧：assets/maps/act1.webp 生图地表，
    // 制作人 2026-11-21"入场背景像 AI 图"，战斗视觉岗）。拍不到（舞台还没画过）就只放程序的虫洞（吸入 + 星丝 + 闪光），没有起始画面层。
    if (!snapshotWarp()) { if (mapTex) { gl.deleteTexture(mapTex); mapTex = null; } warp.map = null; kick(); }
  }

  /** 跃迁起点用"当前画面"（地图 A 的星球地表，页面落地 v1）：把环境 FBO 拷成地图贴图；uv 直接按画布像素换算（FBO 的行序自下而上，所以 y 取反）。 */
  function snapshotWarp() {
    if (!envT || !S.ready) return false;
    try {
      if (mapTex) gl.deleteTexture(mapTex);
      mapTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, mapTex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, envT.fbo);
      gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 0, 0, envT.w, envT.h, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const cw = canvas.width, ch = canvas.height;
      warp.xf = [VW.ox / cw, 1 - VW.oy / ch, VW.kpx / cw, -VW.kpx / ch];
      warp.map = 'snapshot:' + (++snapN); warp.on = true; warp.w = 0;
      kick();
      return true;
    } catch (e) { report(e); return false; }
  }
  let snapN = 0;

  /* —— 上下文丢失 / 恢复 —— */
  const onLost = (e) => { e.preventDefault(); S.lost = true; S.ready = false; loop.stop(); wuiSync(); };
  const onRestored = () => {
    if (api.disposed) return;
    S.lost = false; sceneT = scratchT = envT = null; platT0 = platT1 = null; platKey = ''; mapTex = null; rig = null; R = null; pass.R = null; vfxGL = null; vfxTokK = '';
    l2B = l2F = null; l2Key = ''; delete P.env2; delete P.env2b;   // 战场精修：程序 / 烘焙图随上下文重建（buildPrograms 里按 S.look 重编）
    wuiGL = null; wui.atlas.lost();
    buildPrograms(); waitPrograms();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  /* —— 页面隐藏 / 省电 / 减少动态 —— */
  const onVis = () => { if (doc.hidden) loop.stop(); else kick(); };
  doc.addEventListener('visibilitychange', onVis);
  const offPS = onPowerSave((on) => { S.still = !!on; S.envDirty = true; kick(); });
  if (win) win.addEventListener('resize', onResize);

  /* —— 托管演员（actors/renderer 的 opts.host）—— */
  function wind(x, y, lag, amp) {
    if (!tide.active) return 0;
    const d = foldDist(x, y) + lag * 230;                // 迟滞 = 环晚一点到
    const side = x < FOLD.gate.x ? -1 : 1;               // 往远离隙口的方向吹
    return side * amp * 0.085 * tide.at(d);
  }
  const actorHost = {
    get mesh() { if (!R) { R = createMeshGL({ canvas, gl, fixedSize: true }); pass.R = R; pass.gl = gl; } return R; },
    view: V, kick,
    get running() { return loop.running; }, get fps() { return loop.fps; }, counts: loop.counts,
    attach(L) { addLayer(Object.assign(L, { scenes: L.scenes || ['battle', 'home'], order: 'actors' })); },   // home：主页人物用同一套骨骼演员（src/menu/home_actors.js；渲染器 active 只在主页 / 战斗时为真）
    flashK: 0.73,                                       // 受击闪白峰值 0.75 × 0.73 ≈ 0.55（UI 动效统一 §6.4：.8 以上会把整只洗白）
    detach(L) { removeLayer(L); },
    wind,
    get quality() { return S.quality; },                // 画质档：敌人变体在低档不画花纹与装饰（src/actors/variant，技术美术 2026-11-21）
  };
  const ORDER = { under: 10, actors: 20, over: 30, read: 40 };
  let hasRead = false;
  function addLayer(L) {
    if (layers.indexOf(L) < 0) layers.push(L);
    layers.sort((a, b) => (ORDER[a.order || 'actors'] || 20) - (ORDER[b.order || 'actors'] || 20));
    hasRead = layers.some((x) => x.order === 'read');
    kick();
    return () => removeLayer(L);
  }
  function removeLayer(L) { const i = layers.indexOf(L); if (i >= 0) layers.splice(i, 1); hasRead = layers.some((x) => x.order === 'read'); kick(); }

  /* —— GPU 特效层：两个世界层（under 地面：冲击环、热浪、刻环；over 空中：其余全部 + 常驻附着的星芒 / 余烬 / 落尘）。
   *    自己不起循环：有瞬时特效时 busy() → 舞台升到动作帧率；常驻附着跟舞台待机帧走（≤ 30fps），省电时时间不走（定格）。 —— */
  const XF = [0, 0, 1], RES = [1, 1], T0 = { x: 0, y: 0 }, T1 = { x: 0, y: 0 };
  let vfxFrame = -1;
  function vfxDraw(pass, range) {
    if (!pass.gl || vfxHidden) return;
    if (!vfxGL) { try { vfxGL = createVfxGL(pass.gl, vfx); } catch (e) { report(e); vfxGL = false; } }
    if (!vfxGL) return;
    if (vfxFrame !== ST.frames) { vfxFrame = ST.frames; vfxGL.upload(); }
    pass.toDev(0, 0, T0); pass.toDev(1, 0, T1);
    XF[0] = T0.x; XF[1] = T0.y; XF[2] = T1.x - T0.x; RES[0] = pass.view.cw; RES[1] = pass.view.ch;
    vfxGL.draw(range, XF, RES, pass.amb || [1, 1, 1]);
    gl.bindVertexArray(vao);
  }
  function attachVfxLayers() {
    vfx.setReporter(report);
    addLayer({ id: 'vfx-under', scenes: ['battle'], order: 'under', draw: (pass) => vfxDraw(pass, 'under'), busy: () => vfx.busy(), restored: () => { vfxGL = null; } });
    addLayer({ id: 'vfx-over', scenes: ['battle'], order: 'over',
      update: (dt) => { vfx.step(dt, S.still || S.reduced ? 0 : dt); },
      draw: (pass) => vfxDraw(pass, 'over'), busy: () => vfx.busy(), restored: () => { vfxGL = null; } });
  }

  /* —— 世界层 UI：三批（under 地面 / over 空中 → 吃后期；read 读数 → 后期之后）。自己不起循环：有动画时 busy() → 动作帧率。 —— */
  const WU = {
    xf: [0, 0, 1], res: [1, 1], zoom: [0, 0, 1], amb: [1, 1, 1], ambK: 0, lights: null, plK: 0, tide: [0, 0, 1, -9999], tideK: 0, dimK: 1,
    pal: { track: [0, 0, 0], halo: [0, 0, 0], gold: [1, 1, 1] },
  };
  const WK = { under: { amb: 0.35, pl: 0.35, tide: 1 }, over: { amb: 0.3, pl: 0.3, tide: 1 }, read: { amb: 0.12, pl: 0.3, tide: 0 } };
  function wuiDraw(pass, batch) {
    if (!pass.gl || wuiHidden || !wui.active()) return;
    if (!wuiGL) { try { wuiGL = createWorldGL(pass.gl, wui); } catch (e) { report(e); wuiGL = false; wuiSync(); return; } }
    if (!WU.palOk) wuiPal();
    if (wuiFrame !== ST.frames) { wuiFrame = ST.frames; wui.atlas.setScale(VW.kpx); wui.rebuild(); wuiGL.upload(); }
    pass.toDev(0, 0, T0); pass.toDev(1, 0, T1);
    WU.xf[0] = T0.x; WU.xf[1] = T0.y; WU.xf[2] = T1.x - T0.x; WU.res[0] = pass.view.cw; WU.res[1] = pass.view.ch;
    const f = vfx.screenFx;
    if (batch === 'read' && f.zk !== 1) { WU.zoom[0] = f.zx; WU.zoom[1] = f.zy; WU.zoom[2] = f.zk; } else { WU.zoom[0] = 0; WU.zoom[1] = 0; WU.zoom[2] = 1; }
    const k = WK[batch];
    WU.amb = pass.amb || WU.amb; WU.ambK = k.amb; WU.lights = lights; WU.plK = k.pl;
    WU.tide[0] = FOLD.gate.x; WU.tide[1] = FOLD.gate.y; WU.tide[2] = FOLD.squash; WU.tide[3] = tide.active ? tide.radius : -9999; WU.tideK = k.tide * (S.cur.tide || 0);
    WU.dimK = batch === 'read' ? 1 - (S.cur.dim || 0) * 0.6 : 1;
    WU.frame = ST.frames;
    wuiGL.draw(batch, WU);
    gl.bindVertexArray(vao);
  }
  function wuiPal() {
    const c3 = (n, d) => { const c = cssColor(n); return c ? [c[0], c[1], c[2]] : d; };
    WU.pal.track = c3('--hp-track', [0.11, 0.13, 0.27]); WU.pal.halo = c3('--text-halo-dark', [0.07, 0.09, 0.18]); WU.pal.gold = c3('--gold-bright', [0.9, 0.79, 0.5]);
    WU.palOk = true;
  }
  /** 加载期真画一次世界层程序（1×1，画进 scratch 再清掉）。 */
  function warmWorld() {
    if (!wuiGL) return;
    ensureTargets();
    gl.bindFramebuffer(gl.FRAMEBUFFER, scratchT.fbo); gl.viewport(0, 0, 1, 1); gl.disable(gl.SCISSOR_TEST);
    wuiGL.warm();
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(vao);
    wuiPal();
  }
  /** 常用字（数字、符号、格挡 / 引爆）在空闲时分批栅格化（每批 ≤ 16 个），第一场战斗开场不再集中画字。 */
  function prewarmGlyphs() {
    const A = wui.atlas;
    if (!A.canRaster) return;
    const jobs = [];
    const num = '0123456789/+×-✦';
    for (const [f, sz, st] of [['n6', 15, 'halo'], ['n6', 15, 'none'], ['n6', 20, 'halo'], ['n6', 40, 'stroke'], ['n6', 54, 'stroke'], ['n6', 27, 'stroke']]) for (const ch of num) jobs.push([f, ch, sz, st]);
    for (const ch of '格挡引爆？') { jobs.push(['u5', ch, 15, 'stroke']); jobs.push(['u5', ch, 20, 'label']); }
    const ric = win.requestIdleCallback ? (fn) => win.requestIdleCallback(fn, { timeout: 2000 }) : (fn) => setTimeout(fn, 60);
    const v0 = A.version;
    const step = () => {
      if (api.disposed || A.version !== v0) return;      // 中途换了比例 / 字体：下次用到时再按需画
      for (let i = 0; i < 16 && jobs.length; i++) { const j = jobs.shift(); A.glyph(j[0], j[1], j[2], j[3]); }
      if (jobs.length) ric(step);
      else if (wuiGL && !S.lost) { try { wuiGL.upload(); } catch (e) { report(e); } }   // 画完一次传上 GPU（空闲时，不在战斗第一帧）
    };
    ric(step);
  }
  function attachWorldUI() {
    if (doc && doc.fonts && doc.fonts.addEventListener) doc.fonts.addEventListener('loadingdone', () => { wui.atlas.reset('fonts'); kick(); });
    // 图集整张重来（字体晚到、窗口缩放）后，常用字再在空闲时预热一遍（防抖 300 ms；开局阶段字体会连着到好几次）
    let rpT = 0;
    wui.atlas.onReset(() => { if (!S.ready || api.disposed) return; if (rpT) clearTimeout(rpT); rpT = setTimeout(() => { rpT = 0; prewarmGlyphs(); }, 300); });
    const busy = () => wui.busy();
    addLayer({ id: 'wui-under', scenes: ['battle'], order: 'under', draw: (pass) => wuiDraw(pass, 'under'), busy });   // 上下文恢复由 onRestored + finishPrograms 重建（不挂 restored：它在第一次建演员渲染器时也会被调）
    addLayer({ id: 'wui-over', scenes: ['battle'], order: 'over', draw: (pass) => wuiDraw(pass, 'over'), busy });
    addLayer({ id: 'wui-read', scenes: ['battle'], order: 'read', update: (dt) => { if (wui.active() && !wuiHidden) wui.step(dt * 1000); }, draw: (pass) => wuiDraw(pass, 'read'), busy });
  }

  /* —— 对外 ——（用 defineProperties 拷描述符：Object.assign 会把 getter 求值成死值，scene / still 就永远是创建时的值） */
  Object.defineProperties(api, Object.getOwnPropertyDescriptors({
    gl, view: V, tide, lights, vfx,
    /** 世界层 UI（world_ui.js）：set / del / play / num / hitTest / debugList / active / onActive …（说明 doc/twin-spire/dev/世界层迁移_落地_v1.md）。 */
    world: wui,
    get scene() { return S.scene; },
    get params() { return Object.assign({}, S.cur, { act: S.act }); },
    get still() { return S.still; },
    get quality() { return S.quality; },
    get warping() { return warp.on; },
    /** 战场精修：此刻生效的观感（'v1' 现状 / 'v2' 精修；要了 v2 但画质 low / 程序失败 / 不在战斗 → 'v1'）。 */
    get look() { return look2On() ? 'v2' : 'v1'; },
    /** 切战场观感（'v1' | 'v2'）：v2 程序第一次用时编译；返回请求的观感。 */
    setLook(l) { l = l === 'v2' ? 'v2' : 'v1'; if (l === S.look) return l; S.look = l; if (l === 'v2' && S.ready) env2Build(); platKey = ''; l2Key = ''; S.envDirty = true; kick(); return l; },   // v2 程序在这里就开始（并行）编译
    /** 战场标签（局内开战时 battle_bridge 给）：{ boss } = 首领 / 守关首领战（精修画虚洞门）。 */
    setStageTag(t) { const b = t && t.boss ? 1 : 0; if (b === S.boss) return; S.boss = b; platKey = ''; l2Key = ''; S.envDirty = true; kick(); },
    /** 精修量测：{ want, on, bakes, bakeMs, env2Bad, boss }。 */
    lookStats() { return { want: S.look, on: look2On(), bakes: L2.bakes, bakeMs: L2.bakeMs, env2Bad, boss: S.boss, l2: l2B ? [l2B.w, l2B.h] : null, l2Key }; },
    setScene, setParams, registerScene,
    /** 量演员实际不透明轮廓（主页排版）：下一次画到它时回调 [x0, y0, x1, y1]（设备像素）或 null。 */
    measureActor(a, cb) { measureQ.set(a, cb); kick(); },
    /** 自检：下一次画到它时回调 { rect, w, h, kp, fireH, burn, ignite, vuln, on, off, sil }（整体着色带 / 不带常驻附着、scratch 剪影，RGBA 自下而上的行序）；见 tools/scenarios/burn_edges.mjs。 */
    probeActor(a, cb) { probeQ.set(a, cb); kick(); },
    addLayer, removeLayer,
    actorHost: () => actorHost,
    /** 世界贴花（设计坐标）：{ kind: 'ring' | 'glow', x, y, rx, ry, color: [r,g,b] | css, a, line, scenes }；d = null 删掉。值没变不重画。 */
    setDecal(id, d) {
      if (!d) { if (decals.delete(id)) kick(); return; }
      const c = Array.isArray(d.color) ? d.color : parseColor(d.color) || [1, 1, 1];
      const old = decals.get(id);
      const nd = { kind: d.kind || 'ring', x: +d.x, y: +d.y, rx: +d.rx, ry: +d.ry, color: c, a: d.a == null ? 1 : +d.a, line: d.line || 0.06, scenes: d.scenes || null };
      if (old && old.x === nd.x && old.y === nd.y && old.rx === nd.rx && old.ry === nd.ry && old.a === nd.a && old.kind === nd.kind && old.color[0] === c[0] && old.color[1] === c[1] && old.color[2] === c[2]) return;
      decals.set(id, nd); kick();
    },
    /** 瞬时点光（设计坐标）：{ x, y, gy（地面 y，缺省 y + 110）, color: [r,g,b] | css, k, r, dur }。 */
    light(lo) {
      const c = Array.isArray(lo.color) ? lo.color : parseColor(lo.color) || [1, 1, 1];
      lights.push(Object.assign({}, lo, { color: c }), perfNow());
      kick();
    },
    /** 颜色令牌（识别色等；cast 读过就传进来，省一次 getComputedStyle）。 */
    get colors() { if (!tokens) tokens = readTokens(); if (!rig) rig = actRig(S.act, tokens); return { p1: rig.p.p1, p2: rig.p.p2, hit: rig.hit, slash: rig.slash, soul: rig.light.soul }; },
    setTokens(t) { tokens = Object.assign({}, tokens || {}, t || {}); rig = null; kick(); },
    setQuality(q) { if (q !== 'auto' && !QUALITY[q]) return; try { win.localStorage.setItem(QUALITY_KEY, q); } catch (e) { /* */ } setQualityNow(q === 'auto' ? autoQuality() : q); },
    setActive(on) { on = !!on; if (on === S.active) return; S.active = on; if (!on) loop.stop(); else kick(); },
    /** 导演直接给震屏（设计 px）；null = 回到"跟随 DOM 上的震屏动画"。 */
    setShake(x, y) { if (x == null) { shakeIn.on = false; } else { shakeIn.on = true; shakeIn.x = +x || 0; shakeIn.y = +y || 0; } kick(); },
    kick,
    /** 测试 / 量测钩子 */
    renderNow() { if (S.def.draw) render(perfNow()); return api.stats(); },
    bench(n) {
      n = n || 30; const px = new Uint8Array(4);
      render(perfNow()); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t0 = perfNow();
      for (let i = 0; i < n; i++) { if (!DBG.envHold) S.benchDue = true; render(perfNow()); }   // 每帧都按"时间到点"重画环境（最坏帧口径）；特效重拍里照实际规则停
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return (perfNow() - t0) / n;
    },
    /** 量测拆账：{ envHold, noBloom }（只给 bench / 拆账场景用；返回当前值）。 */
    debugFlags(o) { if (o) Object.assign(DBG, o); return Object.assign({}, DBG); },
    /** 量测：true = 不画特效层（含常驻附着），同一帧背靠背 A/B 算特效的增量。 */
    debugVfx(off) { vfxHidden = !!off; },
    /** 火焰配色方案（特效规范 §2.6，待制作人选）：'A' | 'B' | 'C' | null（= 令牌当前方案）。立即换色板（枪口焰、焰尾弹、灼烧附着、玫瑰火、爆破同时换）。 */
    setFireScheme(k) { fireScheme = FIRE_SCHEMES[k] ? k : null; vfx.setPalette(paletteFromTokens(readVfxTokens(), parseColor)); kick && kick(); return fireScheme; },
    get fireScheme() { return fireScheme; },
    /** 量测：true = 不画世界层 UI（三批都不画；DOM 版也不显示），同一帧背靠背 A/B 算世界层的增量。 */
    debugWui(off) { wuiHidden = !!off; },
    /** 量测拆账：按 id 整层关掉（不 update、不 draw、不算 busy / wantFps）；id = stats().layers 里的名字。返回关掉的层数。 */
    debugLayer(id, off) { let n = 0; for (const L of layers) if (L.id === id) { L.debugOff = !!off; n++; } kick(); return n; },
    /** 定格（截图用）：t = 星潮时间；warp = 跃迁进度 0..1（1 = 收掉）；layers = false 只画环境（量头部背后的背景明度）。 */
    debug(d) {
      d = d || {};
      if (d.t != null) { S.t = +d.t; tide.t = +d.t; tide.advance(0, !S.still && S.cur.tide > 0.01); }
      if (d.warp != null) { const w = +d.warp; warp.on = w < 1; warp.w = w; }
      if (d.layers != null) { for (const L of layers) L.hiddenForDebug = !d.layers; }
      if (d.still != null) S.still = !!d.still;
      S.envDirty = true;
      if (S.def.draw) render(perfNow());
      return api.stats();
    },
    stats() {
      return {
        scene: S.scene, act: S.act, ready: S.ready, still: S.still, quality: S.quality, env: S.q.env,
        canvas: [canvas.width, canvas.height], fps: Math.round(ST.fps * 10) / 10, cpuMs: Math.round(ST.cpuMs * 1000) / 1000,
        frames: ST.frames, envFrames: ST.envFrames, running: loop.running, fpsTarget: loop.running ? loop.fps : 0,
        layers: layers.map((L) => L.id || '?'), platBuilds: ST.platBuilds || 0, envHeld: ST.envHeld || 0, lights: lights.count, warp: warp.on ? Math.round(warp.w * 100) / 100 : 1, autoMs: ST.autoMs, rig: rig ? rig.key : null,
        loop: { frames: loop.counts.frames, rafs: loop.counts.rafs, timers: loop.counts.timers },
      };
    },
    dispose() {
      if (api.disposed) return;
      api.disposed = true;
      wui.setEnabled(false);
      loop.stop(); offPS();
      doc.removeEventListener('visibilitychange', onVis);
      if (win) win.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored);
      try {
        for (const k in P) gl.deleteProgram(P[k].p);
        for (const t of [noiseTex, dummyTex, mapTex]) if (t) gl.deleteTexture(t);
        if (lutTex) gl.deleteTexture(lutTex);
        dropTarget(gl, envT); dropTarget(gl, sceneT); dropTarget(gl, scratchT); dropTarget(gl, platT0); dropTarget(gl, platT1); dropTarget(gl, l2B); dropTarget(gl, l2F);
        if (R) R.dispose();
        if (vfxGL) vfxGL.dispose();
        if (wuiGL) wuiGL.dispose();
      } catch (e) { /* 上下文已丢 */ }
      const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext();
      canvas.remove(); root.removeAttribute('data-gstage');
      if (globalThis[KEY] === api) delete globalThis[KEY];
    },
  }));

  globalThis[KEY] = api;
  api.ok = true;
  try { attachFillLayers(api, { noiseTex: () => noiseTex }); } catch (e) { report(e); }
  attachVfxLayers();   // 战斗填充（① 在 FS_ENV；③ 粒子与 ② 只在 high 档，见 fill_layers.js）
  try { attachLook2Layers(api, { on: look2On, want: () => S.look === 'v2', fgTex: () => (l2F && look2On() ? l2F.tex : null), shift: () => [VW.sx * VW.kpx, -VW.sy * VW.kpx] }); } catch (e) { report(e); }   // 战场精修 v2：前景边缘 + 远 / 近两层粒子（v1 时整层不画）
  attachWorldUI();     // 世界层 UI（血条 / 意图牌 / 伏星位 / 星痕 / 状态小标 / 跳字 / 刻环）
  S.quality = pickQuality();
  try { if (/(?:^|[?&])stagelook=v2(?:&|$)/.test(String(win.location.search).slice(1))) S.look = 'v2'; } catch (e) { /* 缺省现状 */ }   // 战场精修小样开关
  try { if (win.matchMedia) S.reduced = false; } catch (e) { /* 不跟随系统减少动态（制作人 2026-11-20：用省电模式代替） */ }
  buildPrograms();
  fit();
  waitPrograms();
  return api;
}
