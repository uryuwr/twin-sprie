/* 特效模块（fx 岗）· 战斗原型 v1
 * 契约：D:\workspace\html\doc\twin-spire\dev\战斗原型契约_v1.md（§4 控制器循环、§7 事件表 fx 列、§8 性能、§9 fx 要点）。
 *
 * createFx() → ViewModule：mount / update / play / destroy / stats，另有 setSlowmo / idle / clear / active（整合与测试用）。
 * - play(ev, vm) 按事件类型放演出，返回"节拍"Promise（控制器等它再推进下一个事件）；浮字、粒子等尾巴继续播。
 *   vm.speed === 0 时什么都不放、直接返回已完成的 Promise。播放期间只读事件载荷（另读 maxHp 这类不随事件变的显示字段）。
 * - 只放会自己消失的东西（契约 §4）：不写任何停留在屏幕上的状态，update 什么都不写。
 * - 调度（clock.js）：节拍与延时走虚拟时钟（页面隐藏时冻结、慢放时变慢）；画布粒子才开 rAF，粒子全灭即停。
 * - DOM 特效（dom.js）走 WAAPI + 对象池；画布粒子（particles.js）走预分配结构数组。
 * - 位置一律来自 stage 的 services.anchor（含前冲 / 星魂上浮的位移），缺服务时按 vm.scene / figOf 兜底；颜色来自令牌。
 * 本文件不 import CSS（样式 fx.css 由整合入口统一 import），纯 node 下可以带桩空跑（见 test/）。
 * GPU 特效层（特效规范 v1，VFX 岗 2026-11-21）：有全局舞台（统一渲染）时，冲击光 / 斩光 / 弹道 / 粒子 / 环 / 盾 / 刻印 / 引爆 / 伏星翻开
 *   全部交给舞台的 vfx 引擎按卡牌配方 + 稀有度分档演（vfx_play.js、vfx_recipes.js、vfx_motifs.js）；DOM 只留跳字与浮签（读数）。
 *   常驻附着（灼烧边缘火、星痕环绕、易伤、虚弱、格挡）在 update 里按呈现状态推给 vfx.setUnit（值没变不动、零 DOM 写入）。
 *   没有全局舞台（?render=legacy、node 单测）时走原来的 DOM / 画布路径。
 */
import { EV } from '../contracts.js';
import { EV_EXTRA, ENEMIES } from '../../core/index.js';   // 合体技 comboFire / 首领破防（特效美术 2026-11-22）
import { W, H } from '../layout.js';
import { readTokens, isTrapRef } from '../shared.js';
import { createScheduler, RESOLVED } from './clock.js';
import { createParticles, PRESET } from './particles.js';
import { createDomFx, shakeFrames } from './dom.js';
import { stopOf, DET, detSide, detHitOf } from '../director.js';
import { createVfxPlayer } from './vfx_play.js';
import { createIceDom } from './ice_dom.js';   // 凛的冰系状态：世界层不在画时的 DOM 回退（特效美术 2026-11-23）
import { createCutinGate } from '../cutin_gate.js';   // 出牌那一刻的特效等切入播完（同 stage 的出招，特效美术 2026-11-22）
import { worldOf, easeOf } from '../world_view.js';
import { HIT } from '../director.js';
import { CHARACTERS } from '../../core/data/characters.js';
import {
  T, beatOf, cardFxKind, damageKind, isHeavy, shakeLevel, statusShown, statusTone,
  numOffset, slashAngle, slashFlip, markStars, isPid, isEnemyRef, other,
} from './timing.js';

/* 画布精灵：每种颜色一张光点（dot）、一张四芒星（star）。颜色取自令牌（mount 后第一次用到画布时读一次）。 */
const SPR_KEYS = ['p1', 'p2', 'spark', 'hit', 'soul', 'debuff', 'buff', 'block'];
const SPR_TOKENS = ['--c-p1', '--c-p2', '--fx-spark', '--fx-hit', '--soul', '--debuff', '--buff', '--block'];
const SPR_IDX = { p1: 0, p2: 1, spark: 2, hit: 3, soul: 4, debuff: 5, buff: 6, block: 7 };
function dotOf(k) { return (SPR_IDX[k] | 0) * 2; }
function starOf(k) { return (SPR_IDX[k] | 0) * 2 + 1; }
const SPR_PX = 48;
const CANVAS_MAX_K = 1.25;  // 特效画布像素比上限（特效可以低于界面分辨率，性能工程/方法论.md §6；1600×900×1.25 ≈ 9 MB）

const PCLS = { p1: 'ts-p1', p2: 'ts-p2' };
function pcls(pid) { return PCLS[pid] || ''; }
/** 刃口 / 施法环的颜色类：凛取冰色（is-ice，--ice-* 令牌），不随出牌席位变成 1P 青 / 2P 金；其他角色照旧用识别色（审核_凛特效卡面演员_1123 第 7 项）。 */
const ICE_CHARS = new Set(['rin']);

function defaultEnv() {
  const g = globalThis;
  return {
    doc: g.document, win: g,
    now: () => g.performance.now(),
    raf: (f) => g.requestAnimationFrame(f),
    caf: (id) => g.cancelAnimationFrame(id),
    setTimeout: (f, ms) => g.setTimeout(f, ms),
    clearTimeout: (h) => g.clearTimeout(h),
  };
}

/**
 * @param {Object} [opts]
 * @param {boolean} [opts.enabled]  缺省读 URL：?fx=0 关掉全部特效（性能拆账开关，性能工程/范例.md #9）
 * @param {Object} [opts.env]       环境注入（测试桩）：{ doc, win, now, raf, caf, setTimeout, clearTimeout }
 */
export function createFx(opts) {
  opts = opts || {};
  const env = opts.env || defaultEnv();
  const stats = { writes: 0, frames: 0, loops: 0 };
  const sched = createScheduler(env);
  const parts = createParticles();
  const enabled = readEnabled();

  let ctx = null, layer = null, dom = null, world = null, ice = null;
  const seatCls = (pid) => (ICE_CHARS.has(charOf(pid)) ? 'is-ice' : pcls(pid));
  let kd = 1;               // 时长倍数 = 1 / vm.speed
  let slow = 1;             // fx 自己的慢放倍率（≥ 1 变慢）
  let gen = 0;              // 清场序号：延时回调核对它，清场后不再落下迟到的特效
  let reduced = false;      // prefers-reduced-motion：不震屏
  let blockWord = '格挡', detWord = '引爆';
  const shakeKf = [null, null, null, null];
  const shakeDur = [0, T.jitter, T.shake, T.shakeBig];

  // 画布
  let cv = null, g = null, cvK = 0, sizeDirty = true, cvShown = false;
  const sprites = [];
  let px0 = 0, py0 = 0, pw = 0, ph = 0;     // 上一帧画过的范围（只擦这一块）

  let numEase = null;              // 跳字缓动（--fx-ease-num；世界层跳字用）
  let gsv = null, player = null;   // GPU 特效层：全局舞台的 vfx 引擎 + 播放器（mount 时找舞台，没有就留 null 走旧路径）
  const cur = { uid: null, pid: null, fx: 'slash', beamTo: null };   // beamTo：引爆那一拍已打出光束的目标   // 正在结算的那张牌（damage 据此选斩击 / 弹道）
  const lblStack = {};                                  // ref → { t, n }：同一单位短时间内多条浮字往上错开
  const idleWaiters = [];
  const O = { x: 0, y: 0 };                             // 暂存

  function readEnabled() {
    if (opts.enabled != null) return !!opts.enabled;
    const loc = env.win && env.win.location;
    return !(loc && typeof loc.search === 'string' && /[?&]fx=0(&|$)/.test(loc.search));
  }
  /** 运行错误：走控制器的 ctx.report（去重、封顶 100 条，与其它模块同一口径）；没有控制器（单测）时才自己记。 */
  function report(e) {
    if (ctx && typeof ctx.report === 'function') { ctx.report('fx', e); return; }
    const errs = globalThis.__errors;
    if (Array.isArray(errs) && errs.length < 100) errs.push('fx: ' + (e && e.message ? e.message : String(e)));
    if (globalThis.console) console.error(e);
  }

  /* ---------- 查询：锚点 / 缩放 / 朝向 / 数据 ---------- */
  function figFor(ref, vm) {
    const sc = vm && vm.scene;
    if (sc && sc.players && sc.players[ref]) return sc.players[ref];
    const sv = ctx && ctx.services;
    return sv && sv.figOf ? sv.figOf(ref) : null;
  }
  /** 当前锚点（设计坐标）。优先 stage 的 anchor（含前冲、星魂上浮）；没有就按静止站位兜底；都没有返回 null（不放该特效）。 */
  function anchorOf(ref, part, vm) {
    if (!ref || typeof ref !== 'string') return null;
    const sv = ctx && ctx.services;
    if (sv && sv.anchor) {
      const a = sv.anchor(ref, part);
      if (a && a.x === a.x && a.y === a.y) return a;
    }
    if (isTrapRef(ref)) {
      const pl = figFor(ref.slice(0, 2), vm);
      const r = pl && pl.traps ? pl.traps[+ref.slice(4)] : null;
      return r ? { x: r.cx, y: r.cy } : null;
    }
    const f = figFor(ref, vm);
    if (!f) return null;
    return part === 'head' ? f.head : part === 'foot' ? { x: f.x, y: f.y } : f.chest;
  }
  function scaleOf(ref, vm) {
    const f = figFor(isTrapRef(ref) ? ref.slice(0, 2) : ref, vm);
    return f && f.s > 0 ? f.s : 1;
  }
  function faceOf(ref, vm) {
    const f = figFor(ref, vm);
    if (f && (f.face === 1 || f.face === -1)) return f.face;
    return isPid(ref) ? 1 : -1;   // A 布局：玩家朝右、敌人朝左
  }
  function maxHpOf(st, ref) {
    if (!st) return 0;
    if (isPid(ref)) { const p = st.players && st.players[ref]; return p ? p.maxHp | 0 : 0; }
    const es = st.enemies;
    if (es) for (let i = 0; i < es.length; i++) if (es[i].id === ref) return es[i].maxHp | 0;
    return 0;
  }
  function cardDef(id) {
    const C = ctx && ctx.data && ctx.data.CARDS;
    if (!C || id == null) return null;
    if (Array.isArray(C)) { for (let i = 0; i < C.length; i++) if (C[i].id === id) return C[i]; return null; }
    return C[id] || null;
  }
  /** 关键词 / 状态的显示名：KEYWORDS 表优先；表里没有时，有 fallback 用 fallback，
   *  没有 fallback（状态名）才问 selectors.keyword（它缺词时返回通用词并告警）。绝不把键名给玩家。 */
  function kwName(key, fallback) {
    const K = ctx && ctx.data && ctx.data.KEYWORDS;
    const k = K && !Array.isArray(K) ? K[key] : null;
    if (k && k.name) return k.name;
    if (fallback) return fallback;
    const r = ctx && ctx.rules;
    if (r && r.keyword) { try { const w = r.keyword(key); if (w && w.name) return w.name; } catch (e) { /* 缺词 */ } }
    return '';
  }
  /** 同一单位短时间内的多条浮字往上错开。
   *  数字（'block:' 键）：400ms 内的第 n 条往上 n × 22（调用处再 ×2）。
   *  文字浮签：按"前几条现在飘到哪了"挑最低的一档（22 一档、最多 4 档），保证和还看得见的浮签竖直相距 ≥ LBL_GAP。
   *  旧做法只按 400ms 计数：第一条已经上飘 ~11px 时第二条只错开 22，两条重叠（battle_r2 H：虚弱 × 虚弱（下回合），测试岗 2026-11-20）。 */
  const LBL_STEP = 22, LBL_GAP = 20;   // 浮签高约 18（--fx-label-size 下实测 1280 宽 14px）
  /** 浮签关键帧（dom.js KF.label）在播放 ms 时的竖直位移（设计 px，向下为正）；按线性近似。 */
  function labelRise(ms) {
    const p = ms / (T.label || 900);
    if (p <= 0) return 6;
    if (p < 0.15) return 6 - (6 * p) / 0.15;
    if (p < 0.7) return (-10 * (p - 0.15)) / 0.55;
    return -10 - (12 * Math.min(1, p - 0.7)) / 0.3;
  }
  function stackY(ref, delay) {
    const v = sched.vnow() + (delay > 0 ? delay * kd : 0);   // 带延时的浮签按真正开播的时刻算
    if (ref.indexOf('block:') === 0) {
      let e = lblStack[ref];
      if (!e) e = lblStack[ref] = { t: -1e9, n: 0 };
      e.n = v - e.t < 400 * kd ? e.n + 1 : 0;
      e.t = v;
      return (e.n % 4) * 22;
    }
    const life = (T.label || 900) * kd;
    const L = (lblStack[ref] = (lblStack[ref] || []).filter((e) => v - e.t < life));
    const age = (e) => Math.max(0, v - e.t) / kd;
    let best = 0, bestD = -1;
    for (let k = 0; k < 4; k++) {
      const off = k * LBL_STEP, y0 = labelRise(0) - off;
      let d = Infinity;
      for (const e of L) d = Math.min(d, Math.abs(y0 - (labelRise(age(e)) - e.off)));
      if (d >= LBL_GAP) { best = off; bestD = d; break; }
      if (d > bestD) { bestD = d; best = off; }
    }
    L.push({ t: v, off: best });
    return best;
  }
  /** 单位身上浮签的起点 y：不高于头顶锚点下方 34（浮签上飘 22，避开头顶的意图牌；后排小型敌人胸口离头顶只有约 65）。 */
  function labelY(ref, y, vm) {
    const h = anchorOf(ref, 'head', vm);
    return h && y < h.y + 34 ? h.y + 34 : y;
  }
  /** 延时执行（虚拟时间，基准毫秒）；清场后作废；出错只记录，不影响节拍。 */
  function later(ms, fn) {
    const g0 = gen;
    sched.at(ms * kd, () => {
      if (g0 !== gen || !dom) return;
      try { fn(); } catch (e) { report(e); }
    });
  }

  /* ---------- 画布 ---------- */
  function tok(cs, name) { return cs ? String(cs.getPropertyValue(name) || '').trim() : ''; }
  function computed() {
    const w = env.win, d = env.doc;
    return w && w.getComputedStyle && d && d.documentElement ? w.getComputedStyle(d.documentElement) : null;
  }
  /** 任意 CSS 颜色 → [r, g, b, a]（借 1×1 画布规范化）；无效返回 null。 */
  function rgbOf(pg, str) {
    if (!pg || !str) return null;
    pg.fillStyle = 'transparent';
    pg.fillStyle = str;
    const s = String(pg.fillStyle);
    if (s.charCodeAt(0) === 35 && s.length === 7) {
      return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16), 1];
    }
    const m = s.match(/[\d.]+/g);
    if (!m || m.length < 3) return null;
    const a = m.length > 3 ? +m[3] : 1;
    return a > 0 ? [+m[0], +m[1], +m[2], a] : null;
  }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (Math.round(a * 1000) / 1000) + ')'; }
  function makeSprite(rgb, core) {
    if (!rgb) return null;
    const c = env.doc.createElement('canvas');
    c.width = c.height = SPR_PX;
    const x = c.getContext ? c.getContext('2d') : null;
    if (!x) return null;
    const h = SPR_PX / 2, a = rgb[3];
    const gr = x.createRadialGradient(h, h, 0, h, h, h);
    gr.addColorStop(0, rgba(rgb, a));
    gr.addColorStop(core ? 0.2 : 0.3, rgba(rgb, a * 0.7));
    gr.addColorStop(core ? 0.5 : 0.65, rgba(rgb, a * 0.2));
    gr.addColorStop(1, rgba(rgb, 0));
    x.fillStyle = gr;
    x.fillRect(0, 0, SPR_PX, SPR_PX);
    if (core) {
      // 四芒星：两条细长菱形交叉 + 亮核
      const r = h * 0.95, ri = h * 0.16;
      x.fillStyle = rgba(rgb, a);
      x.beginPath();
      x.moveTo(h, h - r);
      x.quadraticCurveTo(h + ri, h - ri, h + r, h);
      x.quadraticCurveTo(h + ri, h + ri, h, h + r);
      x.quadraticCurveTo(h - ri, h + ri, h - r, h);
      x.quadraticCurveTo(h - ri, h - ri, h, h - r);
      x.fill();
      x.fillStyle = rgba(core, core[3]);
      x.beginPath();
      x.arc(h, h, h * 0.14, 0, Math.PI * 2);
      x.fill();
    }
    return c;
  }
  function buildSprites() {
    const cs = computed();
    const probe = env.doc.createElement('canvas');
    probe.width = probe.height = 1;
    const pg = probe.getContext ? probe.getContext('2d') : null;
    const core = rgbOf(pg, tok(cs, '--fx-spark'));
    for (let i = 0; i < SPR_KEYS.length; i++) {
      const rgb = rgbOf(pg, tok(cs, SPR_TOKENS[i]));
      sprites[i * 2] = makeSprite(rgb, null);
      sprites[i * 2 + 1] = makeSprite(rgb, core || rgb);
    }
  }
  /** 第一次用到画布时才建；尺寸只在循环没跑、且窗口变过时重量一次（不在帧里读布局）。 */
  function ensureCanvas() {
    if (cv === false || !layer) return false;
    if (!cv) {
      const c = env.doc.createElement('canvas');
      const gg = c.getContext ? c.getContext('2d') : null;
      if (!gg) { cv = false; return false; }
      cv = c; g = gg;
      c.className = 'ts-fx-canvas';
      c.style.width = W + 'px'; c.style.height = H + 'px';
      layer.insertBefore(c, layer.firstChild);
      stats.writes += 3;
      buildSprites();
    }
    if (sizeDirty && !sched.running()) {
      sizeDirty = false;
      const r = cv.getBoundingClientRect ? cv.getBoundingClientRect() : null;
      const dpr = (env.win && env.win.devicePixelRatio) || 1;
      let k = (r && r.width > 0 ? r.width / W : 1) * dpr;
      k = k < 0.5 ? 0.5 : k > CANVAS_MAX_K ? CANVAS_MAX_K : k;
      k = Math.round(k * 4) / 4;   // 量化：缩放微动时不反复重建画布
      if (k !== cvK) { cvK = k; cv.width = Math.round(W * k); cv.height = Math.round(H * k); pw = 0; stats.writes += 2; }
      g.setTransform(k, 0, 0, k, 0, 0);
    }
    if (!cvShown) { cv.style.visibility = 'visible'; cvShown = true; stats.writes++; }
    return true;
  }
  /** 有新的画布特效：确保画布在、循环在跑。 */
  function kick() {
    if (!ensureCanvas()) { parts.clear(); return; }
    if (!sched.running()) stats.loops++;
    sched.kick();
  }
  /** 帧消费者（只在有粒子 / 飞行星芒时被调用）：擦上一帧的范围 → 推进 → 画。零分配。 */
  function frameFx(dt) {
    if (pw > 0) g.clearRect(px0, py0, pw, ph);
    const alive = parts.step(dt);
    if (alive) {
      parts.draw(g, sprites);
      px0 = parts.bx0 - 2; py0 = parts.by0 - 2;
      pw = parts.bx1 - parts.bx0 + 4; ph = parts.by1 - parts.by0 + 4;
    } else pw = 0;
    stats.frames++;
    return alive;
  }
  function onLoopStop() {
    if (g && pw > 0) { g.clearRect(px0, py0, pw, ph); pw = 0; }
    if (cv && cvShown) { cv.style.visibility = 'hidden'; cvShown = false; stats.writes++; }
    checkIdle();
  }

  /* ---------- 空闲判定 ---------- */
  function busyNow() { return (dom ? dom.active() : 0) > 0 || sched.running() || sched.pending() > 0; }
  function checkIdle() {
    if (!idleWaiters.length || busyNow()) return;
    const ws = idleWaiters.splice(0);
    for (let i = 0; i < ws.length; i++) ws[i]();
  }

  /* ---------- 震屏 ---------- */
  function doShake(lv) {
    if (reduced || !lv || !dom) return;
    dom.shake(world, shakeKf[lv], shakeDur[lv], lv);
  }

  /* ---------- 各事件的演出（返回基准节拍 ms；与 timing.beatOf 一一对应） ---------- */

  /** 命中落点：冲击光、火花、格挡盾闪与格挡数、伤害数、震屏。 */
  function land(ev, x, y, s, heavy, lv, kind, vm, det) {
    const blocked = ev.blocked | 0, loss = ev.hpLoss | 0;
    // 导演 · 命中拍：震屏、冲击光与顿帧同一刻起；数字等顿帧结束才弹（规范 §6.1）
    const stop = stopOf(ev, maxHpOf(vm.state, ev.target));
    numOffset(ev.hit || 1, O);
    const stopN = Math.max(stop, player ? player.stopFloor(ev) : 0, detStop(det, ev));   // 稀有卡收尾段 / 配合引爆的顿帧下限（同 stage）
    if (loss > 0 && !player) {
      dom.impact(x, y, (kind === 'thorns' || kind === 'direct' ? 0.5 : heavy ? 0.95 : 0.72) * s, 0);
      parts.burst(x, y, heavy ? 10 : 6, PRESET.spark, dotOf('hit'), kd, s);
      kick();
    }
    // 格挡数放在胸口左下、掉血数放在右上：同一段命中时两者上下错开，不再叠在同一高度（测试报告问题 5）
    if (blocked > 0) {
      if (!player) dom.shield(x + faceOf(ev.target, vm) * 62 * s, y, s, 0);
      dom.num(x - 58 * s, y + 20 * s + stackY('block:' + ev.target, stopN) * 2, String(blocked), blockWord, 'is-block', false, stopN);
    }
    // 引爆之后那段：配合引爆 = 大号 × 1.2（必大号）、自爆 = 0.8 且不用大号（director.DET）
    const dc = det === 'coop' ? ' is-det-co' : det === 'self' ? ' is-det-self' : '';
    const big = det ? DET[det].big : heavy && loss >= blocked;
    if (loss > 0) dom.num(x + (O.x + 62) * s, y + O.y * s, String(loss), '', (isPid(ev.target) ? 'is-hurt' : '') + dc, big, stopN);
    if (det === 'coop' && loss > 0) lv = Math.max(lv | 0, HIT[DET.coop.hit].shake);
    if (lv) doShake(lv);
  }
  /* —— 引爆两套（v1.8，特效美术 2026-11-22）：引爆时记下 { by, target, side }，紧跟的那段伤害（同一出手者打同一目标）按这一套放跳字 / 命中档；
   *     stage 在 fx 之前处理同一条 damage，经 services.vfxStopMin / vfxTierMin 读同一份（不消耗），fx 的 DAMAGE 处理完才消耗。 —— */
  let detPend = null;
  function detStop(side, ev) {
    if (side !== 'coop' || !((ev.hpLoss | 0) > 0)) return 0;
    return HIT[DET.coop.hit].stop;
  }

  const HANDLERS = {};

  /* —— 合体技 / 首领破防（特效美术 2026-11-22）——
   * comboFire：合体技切入播完之后放预兆（两人武器起反应 + 脚下识别色刻环 + 两色星辉汇向首领），节拍 = 等切入 + 预兆 0.34 s，伤害（damage{cause:'combo'}）落在预兆之后；
   * 首领护盾碎裂：合体技清格挡（blockReset 落在 comboFire 与合体伤害之间）= 完整版（碎裂 + 踉跄 + 破绽标记）；普通攻击把首领格挡打穿（挡掉 ≥ 8、格挡归零）= 小号碎裂；
   * 数值岗的护盾 / 破绽事件定名后，在 BREAK_EVENTS 里加一行（事件类型 → 破防类型），不用改别处。 */
  const BREAK_EVENTS = Object.freeze({});   // 以后再有别的破防类事件：事件类型 → bossBreak 的 kind
  // v1.8（主数值岗 2026-11-22 定名）：ward 星障展开 / 削弱 / 重聚；guardBreak 合体技击碎星障（破防那一下）；dazed 首领失衡；comboHold 只在星位盘（HUD）上，世界里不演
  HANDLERS.guardBreak = (ev, vm) => {
    if (player) player.guardBreak(ev);
    if (ev.daze) { const t = anchorOf(ev.eid, 'head', vm); if (t) breakLabel(ev.eid, t, scaleOf(ev.eid, vm), vm); }   // 星锁 = 打断（战斗视觉岗 2026-11-22）
    return 260;
  };   // 破防那一下停一拍（跳字 / 状态小标排在碎裂之后）   // 破防那一下停一拍（跳字 / 状态小标排在碎裂之后）
  HANDLERS.ward = (ev) => { if (player) player.ward(ev); return ev && ev.cause === 'form' ? 0 : 160; };
  HANDLERS.dazed = (ev) => { if (player) player.dazed(ev); return 120; };
  // v1.8 星露：露滴飞到 / 喝下（节拍 = 飞行时长，随后的回复 / 格挡 / 状态跳字等露滴到了才出）
  HANDLERS.itemUse = (ev) => { const ms = player ? player.itemUse(ev) : 0; return Math.max(120, ms); };
  HANDLERS.thornsHit = (ev, vm) => {
    if (player) player.thornsHit(ev);
    const a = anchorOf(ev.pid, 'chest', vm);
    if (a) dom.num(a.x, labelY(ev.pid, a.y - 44 * scaleOf(ev.pid, vm), vm) - stackY(ev.pid), '荆棘回刺', '', 'is-label ' + pcls(ev.pid), false, 0);
    return 0;   // 紧随的 damage 事件按实际扣血 / 格挡跳数字。
  };
  // v1.8 迎击：焰弹与来袭攻击半路对撞，对撞点跳"迎击 −N"（格挡色：这一截伤害被抵掉了）；随后敌人那一段伤害照常（已减过）
  HANDLERS.intercept = (ev, vm) => {
    let P = player ? player.intercept(ev) : null;
    if (!P) { const a = anchorOf(ev.pid, 'chest', vm), b = anchorOf(ev.eid, 'chest', vm); if (a && b) P = { x: a.x + (b.x - a.x) * 0.45, y: a.y + (b.y - a.y) * 0.45 }; }
    if (P && (ev.dmg | 0) > 0) dom.num(P.x, P.y - 34, '−' + (ev.dmg | 0), '迎击', 'is-block', false, 100);
    return 220;
  };
  const isBoss = (ref) => { const st = lastVm && lastVm.state; if (st && st.enemies) for (const e of st.enemies) if (e.id === ref) return !!(ENEMIES[e.key] && ENEMIES[e.key].boss); return false; };
  HANDLERS[EV_EXTRA.COMBO_FIRE] = (ev, vm) => {
    if (!player) return 0;
    const sv = ctx && ctx.services, cut = cutGate.attached && !globalThis.__tsCutinWaitOff && sv && sv.cutinPeek && sv.cutinPeek(ev, vm);
    const g0 = gen, go = () => { if (g0 === gen && player) player.comboTell(ev); };
    if (!cut) { go(); return 340; }
    return cutGate.afterThisCutin(2600 * kd).then(() => { go(); return sched.wait(340 * kd); });
  };
  HANDLERS[EV.BLOCK_RESET] = (ev) => {
    if (!player || !ev || !ev.targets) return 0;
    if (player.v18) return 0;   // v1.8 由 guardBreak 演破防
    for (const t of ev.targets) if (player.comboOn(t)) player.bossBreak({ eid: t, kind: 'shield' });
    return 0;
  };
  for (const k in BREAK_EVENTS) HANDLERS[k] = (ev) => { if (player && ev) player.bossBreak({ eid: ev.eid || ev.target, kind: BREAK_EVENTS[k] }); return 0; };

  HANDLERS[EV.CARD_PLAY] = (ev, vm) => {
    cur.uid = ev.uid; cur.pid = ev.pid; cur.fx = cardFxKind(cardDef(ev.id)); cur.beamTo = null;
    if (player) {
      // 这条出牌排了切入（稀有 / 双人卡）：出牌那一刻的特效（施放母题、焰心蓄力、武器起反应）等切入播完再放，和演员出招同一刻；没排切入下一个微任务就放
      const sv = ctx && ctx.services;
      if (!cutGate.attached || globalThis.__tsCutinWaitOff || !(sv && sv.cutinPeek && sv.cutinPeek(ev, vm))) player.cardStart(ev);
      else { const g0 = gen; cutGate.afterThisCutin(2600 * kd).then(() => { if (g0 === gen && player) player.cardStart(ev); }); }
      return 0;
    }
    if (cur.fx === 'cast' && ev.slot == null) {
      // 施放（技能 / 能力）：出牌者胸口一圈识别色微光；伏星牌的飞行归 cards
      const a = anchorOf(ev.pid, 'chest', vm);
      if (a) dom.ring(a.x, a.y, 44 * scaleOf(ev.pid, vm), seatCls(ev.pid), false, 0);
    }
    return 0;
  };

  HANDLERS[EV.CARD_MOVE] = (ev) => {
    if (ev.uid === cur.uid) { cur.uid = null; cur.pid = null; cur.fx = 'slash'; cur.beamTo = null; detPend = null; }
    if (player) player.cardEnd(ev.uid);
    return 0;
  };

  /** 射击光束：施放者枪口（stage 的 muzzle 锚点，含后坐 / 前冲）→ (tx, ty)。
   *  没有枪口的（灰盒、近战演员施放）services 退回胸口：这时照旧从胸口前 40px 起（演员接入说明 · 锚点；测试岗 2026-11-20）。 */
  function beamOf(src, tx, ty, vm) {
    const a = anchorOf(src, 'muzzle', vm);
    if (!a) return;
    const c = anchorOf(src, 'chest', vm);
    const fb = !c || (c.x === a.x && c.y === a.y);
    dom.beam(a.x + (fb ? 40 * faceOf(src, vm) : 0), a.y, tx, ty, pcls(src));
  }

  HANDLERS[EV.DAMAGE] = (ev, vm) => {
    const fxk = cur.pid != null && cur.pid === ev.src ? cur.fx : null;
    const kind = damageKind(ev, fxk);
    const t = anchorOf(ev.target, 'chest', vm);
    const det = detHitOf(ev, detPend);
    if (det) detPend = null;   // 只算紧跟引爆的那一段（多段攻击的后几段照常）
    if (t) {
      const s = scaleOf(ev.target, vm), mh = maxHpOf(vm.state, ev.target);
      const heavy = isHeavy(ev, mh), lv = shakeLevel(ev, mh);
      const tx = t.x, ty = t.y;
      if (player) {
        // GPU 路径：武器 / 弹道 / 命中 / 收尾全按配方演；跳字等弹道落点（lead）+ 顿帧
        const stop = Math.max(stopOf(ev, mh), player.stopFloor(ev), detStop(det, ev));
        const lead = player.hit(ev, stop * kd);
        if (ev.kind === 'attack' && (ev.blocked | 0) >= 8 && (ev.block | 0) === 0 && isBoss(ev.target) && !player.comboOn(ev.target)) later(lead, () => player.bossBreak({ eid: ev.target, kind: 'pierce' }));   // 首领格挡被打穿：小号碎裂
        if (ctx && ctx.emit) ctx.emit('fx:hit', { lead: lead / 1000 });   // 音效：弹道落点时刻（秒）按特效实际飞行时长对齐（音效补完岗 2026-11-21）
        if (det && player.detHit) player.detHit(ev, det, lead);
        if (lead > 0) later(lead, () => land(ev, tx, ty, s, heavy, lv, kind, vm, det));
        else land(ev, tx, ty, s, heavy, lv, kind, vm, det);
        return beatOf(ev, fxk);
      }
      if (kind === 'shot') {
        // 弹道：施放者枪口 → 目标胸口；命中落点等光束到了再落。引爆在前时光束已在引爆那一拍从枪口打出（见 DETONATE），这里不再画
        if (cur.beamTo === ev.target) cur.beamTo = null;
        else beamOf(ev.src, tx, ty, vm);
        later(T.shotLead, () => land(ev, tx, ty, s, heavy, lv, kind, vm, det));
      } else {
        if (ev.trapCard && cardDef(ev.trapCard)?.char === 'rin') {
          dom.slash(tx, ty, -12, false, 0.85 * s, 'is-frost-blade', true);
        } else if (kind === 'slash') {
          dom.slash(tx, ty, slashAngle(ev.hit), slashFlip(ev.hit), 0.6 * s * (heavy || det === 'coop' ? 1.3 : 1), seatCls(ev.src), heavy || det === 'coop');
        }
        land(ev, tx, ty, s, heavy, lv, kind, vm, det);
      }
    }
    return beatOf(ev, fxk);
  };

  HANDLERS[EV.BLOCK] = (ev, vm) => {
    const t = anchorOf(ev.target, 'chest', vm);
    if (t && ev.delta > 0 && player) {
      player.block(ev);
      const s = scaleOf(ev.target, vm), delay = ev.cause === 'card' && isPid(ev.src) && ev.src !== ev.target ? T.mote : 0;
      dom.num(t.x - 58 * s, t.y + 20 * s + stackY('block:' + ev.target) * 2, '+' + ev.delta, blockWord, 'is-block', false, delay);
      return beatOf(ev);
    }
    if (t && ev.delta > 0) {
      const s = scaleOf(ev.target, vm);
      let delay = 0;
      if (ev.cause === 'card' && isPid(ev.src) && ev.src !== ev.target) {
        // 给搭档加盾：一枚出牌者色星芒飞过去，盾闪随后
        const a = anchorOf(ev.src, 'chest', vm);
        if (a) { parts.line(a.x, a.y, t.x, t.y, 50, T.mote * kd, 0, starOf(ev.src), 20, 0); kick(); }
        delay = T.mote;
      }
      dom.shield(t.x + faceOf(ev.target, vm) * 62 * s, t.y, s, delay);
      // 伏星给盾和实际吸收共享左下方的行位；后来的一行从下方开始，先出现的一行继续上飘。
      dom.num(t.x - 58 * s, t.y + 20 * s + stackY('block:' + ev.target) * 2, '+' + ev.delta, blockWord, 'is-block', false, delay);
    }
    return beatOf(ev);
  };

  HANDLERS[EV.STATUS] = (ev, vm) => {
    if (player) player.status(ev);
    if (!statusShown(ev)) return 0;
    // 「霜痕」在玩家身上属于霍克，敌人的同名数值字段表示凛造成的冻伤。
    const name = kwName(ev.key === 'frost' && isEnemyRef(ev.target) ? 'frostWound' : ev.key, '');
    const t = anchorOf(ev.target, 'chest', vm);
    if (t && name) {
      const s = scaleOf(ev.target, vm);
      const tone = statusTone(ev.key, ev.delta);
      const text = typeof ev.delta === 'number' ? name + ' ' + (ev.delta > 0 ? '+' : '') + ev.delta : name;
      let delay = 0;
      if (isEnemyRef(ev.src) && ev.src !== ev.target && !player) {
        // 孢爆、掠食者之怒这类"从别处飞来"的状态：先飞一枚小光点
        const a = anchorOf(ev.src, 'chest', vm);
        if (a) { parts.line(a.x, a.y, t.x, t.y, 60, T.mote * kd, 0, dotOf(tone), 18, 5); kick(); }
        delay = T.mote;
      }
      dom.num(t.x - 42 * s, labelY(ev.target, t.y - 72 * s, vm) - stackY(ev.target, delay), text, '', 'is-label is-' + tone, false, delay);
    }
    return beatOf(ev);
  };

  HANDLERS[EV.MARK] = (ev, vm) => {
    if (player) { player.mark(ev); return beatOf(ev); }
    const c = ev.color, cls = pcls(c);
    if (ev.cause === 'card') {
      // 刻印：N 枚识别色星芒从上方落进胸口，落点一闪
      const t = anchorOf(ev.target, 'chest', vm);
      if (t) {
        const s = scaleOf(ev.target, vm), k = markStars(ev.delta);
        for (let i = 0; i < k; i++) {
          parts.line(t.x + (i - (k - 1) / 2) * 18 * s, t.y - 86 * s, t.x, t.y, -6, T.markFall * kd, i * T.markGap * kd, starOf(c), 18 * s, 2);
        }
        if (k) kick();
        dom.glint(t.x, t.y, 0.8 * s, cls, k ? T.markFall + (k - 1) * T.markGap : 0);
      }
    } else if (ev.cause === 'soul') {
      // 星魂之助·星印：从星魂飞到敌人
      const t = anchorOf(ev.target, 'chest', vm), a = anchorOf(ev.by, 'chest', vm);
      if (t) {
        if (a) { parts.line(a.x, a.y, t.x, t.y, 70, T.mote * kd, 0, starOf(c), 20, 4); kick(); }
        dom.glint(t.x, t.y, 0.8 * scaleOf(ev.target, vm), cls, a ? T.mote : 0);
      }
    } else if (ev.cause === 'echo' && !ev.lethal) {
      // 回响：目标胸口 → 拱起 → 并入星光连线中点 → 沿连线飞到引爆者的搭档（骨架 §5.1 ⑥）
      // 引爆把目标打死时（lethal）不飞：那一层随死亡清零，飞向正在消散的目标会误导；只留引爆爆点
      const t = anchorOf(ev.target, 'chest', vm);
      if (t) {
        const to = other(ev.by);
        const l = vm.scene && vm.scene.link;
        if (l) parts.echo(t.x, t.y, l, to === 'p2' ? 1 : 0, 120, T.echo * kd, T.echoSplit, starOf(c), 24, 8);
        else {
          const b = anchorOf(to, 'chest', vm);
          if (b) parts.line(t.x, t.y, b.x, b.y, 140, T.echo * kd, 0, starOf(c), 24, 8);
        }
        kick();
        dom.glint(t.x, t.y, 0.6 * scaleOf(ev.target, vm), cls, 0);   // 目标身上留下的那一层
      }
    }
    // consume / decay 不演（星光连线也不亮，契约 §7）
    return beatOf(ev);
  };

  HANDLERS[EV.DETONATE] = (ev, vm) => {
    const t = anchorOf(ev.target, 'chest', vm);
    // 两套引爆（director.DET）：配合引爆（引爆搭档的星痕）= 双色 + 浮签照常 + 震 2 档；自爆（引爆自己的星痕）= 单色 + 小号浮签 + 轻抖
    const side = detSide(ev), D = DET[side];
    detPend = { by: ev.by, target: ev.target, side };
    const tag = 'is-label ' + pcls(ev.by) + (side === 'self' ? ' is-small' : '');
    // 射击牌的引爆排在第一段伤害之前（规则事件顺序）：枪口在命中帧开火，光束要和引爆同一拍打出去，
    // 否则开枪 → 引爆爆点 → 约 0.25 秒后才见光束（测试岗 2026-11-20 run_screens 开枪时序）。随后那段伤害不再画光束。
    if (t && player) {
      player.detonate(ev, side);
      const s = scaleOf(ev.target, vm);
      dom.num(t.x, labelY(ev.target, t.y - 80 * s, vm) - stackY(ev.target), detWord + ' ×' + (ev.layers | 0), '', tag, false, 0);
      doShake(D.shake);
      return beatOf(ev);
    }
    if (t && cur.fx === 'shot' && cur.pid === ev.by && cur.beamTo == null) { beamOf(ev.by, t.x, t.y, vm); cur.beamTo = ev.target; }
    if (t) {
      const s = scaleOf(ev.target, vm), L = Math.min(ev.layers | 0, 6);
      // 爆点半径 92（骨架 §5.1 ⑤），颜色 = 被引爆的星痕色；盖住星痕计数是有意的。配合引爆再套一圈引爆者色的外环 + 两色碎片；自爆单色小一圈
      if (side === 'coop') {
        dom.ring(t.x, t.y, 92 * s, pcls(ev.color), false, 0);
        dom.ring(t.x, t.y, 124 * s, pcls(ev.by), false, 60);
        dom.impact(t.x, t.y, 1.05 * s, 0);
        parts.burst(t.x, t.y, 6 + 2 * L, PRESET.shard, starOf(ev.color), kd, s);
        parts.burst(t.x, t.y, 6 + 2 * L, PRESET.shard, starOf(ev.by), kd, s);
      } else {
        dom.ring(t.x, t.y, 70 * s, pcls(ev.color), false, 0);
        dom.impact(t.x, t.y, 0.7 * s, 0);
        parts.burst(t.x, t.y, 5 + 2 * L, PRESET.shard, starOf(ev.color), kd, s);
      }
      parts.burst(t.x, t.y, 6, PRESET.spark, dotOf('hit'), kd, s);
      kick();
      dom.num(t.x, labelY(ev.target, t.y - 80 * s, vm) - stackY(ev.target), detWord + ' ×' + (ev.layers | 0), '', tag, false, 0);
      doShake(D.shake);   // 配合引爆 2 档、自爆 1 档（director.DET）
    }
    return beatOf(ev);
  };

  HANDLERS[EV.TRAP_FLIP] = (ev, vm) => {
    const ref = ev.owner + '#t' + ev.slot;
    const a = anchorOf(ref, 'chest', vm);
    if (a && player) {
      player.trapFlip(ev);
      const def = cardDef(ev.id), s = scaleOf(ev.owner, vm);
      if (def && def.name) dom.num(a.x, a.y - 44 * s - stackY(ref), def.name, '', 'is-label is-small ' + pcls(ev.by), false, 0);
      return beatOf(ev);
    }
    if (a) {
      const s = scaleOf(ev.owner, vm), cls = pcls(ev.by), fb = ev.cause === 'fallback';
      dom.flip(a.x, a.y, s, cls);
      dom.ring(a.x, a.y, (fb ? 26 : 34) * s, cls, false, 0);
      parts.burst(a.x, a.y - 6 * s, fb ? 4 : 9, PRESET.pop, starOf(ev.by), kd, s);
      kick();
      const def = cardDef(ev.id);
      if (def && def.name) dom.num(a.x, a.y - 44 * s - stackY(ref), def.name, '', 'is-label is-small ' + cls, false, 0);
    }
    return beatOf(ev);
  };

  HANDLERS[EV.ENEMY_ACT] = (ev, vm) => {
    // 精英 / 首领出招的专属母题：预兆 + 施放（特效 v2 · 敌人母题，vfx_enemy.js）；之后每段 damage 由 player.hit 接着演
    if (player) player.enemyAct(ev);
    // 出手的招式名飘一次（意图牌上只有图标和数字；招式名平时在意图牌的悬停浮窗里）
    const t = anchorOf(ev.eid, 'chest', vm);
    if (t && ev.label) {
      const s = scaleOf(ev.eid, vm);
      dom.num(t.x, labelY(ev.eid, t.y - 72 * s, vm) - stackY(ev.eid), ev.label, '', 'is-label is-act', false, 0);
    }
    return 0;
  };

  HANDLERS[EV.ENEMY_ACT_END] = (ev) => { if (player) player.enemyEnd(ev); return 0; };

  HANDLERS[EV.TARGET_REVEAL] = (ev, vm) => {
    if (player) player.reveal(ev);
    // 凝视：？ 揭晓：被选中的人胸口一圈白光向内收（实线由 stage 按 intent.target 画）
    const t = anchorOf(ev.target, 'chest', vm);
    if (t) dom.ring(t.x, t.y, 70 * scaleOf(ev.target, vm), 'is-unknown', true, 0);
    return beatOf(ev);
  };

  HANDLERS[EV.INTENT_BROKEN] = (ev, vm) => {
    const t = anchorOf(ev.eid, 'head', vm);
    if (t) {
      const s = scaleOf(ev.eid, vm);
      if (player) player.chargeBreak(ev);   // GPU：蓄力光被打散（特效美术 2026-11-22）
      else { dom.impact(t.x, t.y, 0.6 * s, 0); parts.burst(t.x, t.y, 8, PRESET.spark, dotOf('hit'), kd, s); kick(); }
      breakLabel(ev.eid, t, s, vm);
    }
    return beatOf(ev);
  };
  /** 打断成功的浮签"打断！"（战斗视觉岗 2026-11-22：蓄力被打断 / 合体技星锁让首领失衡；意图牌碎裂由 stage 放）。 */
  function breakLabel(eid, t, s, vm) {
    dom.num(t.x, labelY(eid, t.y - 72 * s, vm) - stackY(eid), '打断！', '', 'is-label is-act', false, 0);
  }

  HANDLERS[EV.DEATH] = (ev, vm) => {
    if (player) { player.death(ev); return 0; }
    // 消散：光点上浮（单位本身的消散动作是 stage 的 act('die')）
    const t = anchorOf(ev.target, 'chest', vm);
    if (t) {
      const s = scaleOf(ev.target, vm);
      parts.burst(t.x, t.y, 16, PRESET.rise, dotOf('spark'), kd, s);
      parts.burst(t.x, t.y, 6, PRESET.pop, starOf('spark'), kd, s);
      kick();
    }
    return 0;
  };

  HANDLERS[EV.DOWN] = (ev, vm) => {
    if (player) { player.down(ev); return 0; }
    const t = anchorOf(ev.pid, 'chest', vm);
    if (t) {
      const s = scaleOf(ev.pid, vm);
      dom.ring(t.x, t.y, 60 * s, 'is-soul', false, 0);
      parts.burst(t.x, t.y, 14, PRESET.rise, dotOf('soul'), kd, s);
      kick();
    }
    return 0;
  };

  HANDLERS[EV.REVIVE] = (ev, vm) => {
    if (player) { player.revive(ev); return 0; }
    // 唤醒：付费者的星芒飞过去，被唤醒者一圈识别色向内收、星点上浮
    const t = anchorOf(ev.pid, 'chest', vm);
    if (t) {
      const s = scaleOf(ev.pid, vm);
      const a = isPid(ev.by) && ev.by !== ev.pid ? anchorOf(ev.by, 'chest', vm) : null;
      if (a) parts.line(a.x, a.y, t.x, t.y, 60, T.mote * kd, 0, starOf(ev.by), 20, 4);
      dom.ring(t.x, t.y, 70 * s, pcls(ev.pid), true, a ? T.mote : 0);
      parts.burst(t.x, t.y + 40 * s, 16, PRESET.rise, starOf(ev.pid), kd, s);
      kick();
    }
    return 0;
  };

  HANDLERS[EV.SOUL_AID] = (ev, vm) => {
    if (ev.kind !== 'mark') {
      const a = anchorOf(ev.pid, 'chest', vm), t = anchorOf(ev.target, 'chest', vm);
      if (a && t) { parts.line(a.x, a.y, t.x, t.y, 60, T.mote * kd, 0, starOf(ev.pid), 20, 6); kick(); }
    }
    return beatOf(ev);
  };

  /* ---------- ViewModule ---------- */

  function onVis() { if (env.doc.hidden) sched.pause(); else sched.resume(); }
  function onResize() { sizeDirty = true; }

  const cutGate = createCutinGate();
  function mount(c) {
    ctx = c;
    cutGate.attach(c);
    // stage 的 onDamage 先于 fx 处理同一条 damage，经这两个服务读顿帧 / 命中档下限：稀有卡收尾段（GPU 播放器）、配合引爆之后那段（GPU / DOM 两路都有）
    if (c.services) {
      c.services.vfxStopMin = (ev) => Math.max(player ? player.stopFloor(ev) : 0, detStop(detHitOf(ev, detPend), ev));
      c.services.vfxTierMin = (ev) => (detHitOf(ev, detPend) === 'coop' && (ev.hpLoss | 0) > 0 ? DET.coop.hit : 0);
    }
    const doc = env.doc;
    world = c.dom && c.dom.world;
    layer = doc.createElement('div');
    layer.className = 'ts-fx';
    layer.setAttribute('aria-hidden', 'true');
    layer.style.width = W + 'px'; layer.style.height = H + 'px';
    if (world) world.appendChild(layer);
    stats.writes += 4;
    // （原来的 ts-fxui 界面层已删：能量球闪、牌堆计数跳这类界面闪光由 hud 在 ts-hud 层自己做，契约 LAYERS）

    dom = createDomFx(layer, env, stats, checkIdle);
    ice = createIceDom(layer, doc, stats);
    if (sched.rate() !== 1) dom.setRate(sched.rate());   // mount 之前就设了慢放
    { const tk = c.tokens || readTokens(doc); dom.setEase(Object.assign({}, tk.fx.ease, { enter: tk.ease.enter, exit: tk.ease.exit })); numEase = easeOf(tk.fx.ease.num); }   // 缓动走令牌 --fx-ease-* / --ease-enter / exit
    // 世界层迁 GPU（2026-11-21）：世界层 UI 在画时，跳字 / 浮签画进全局舞台的读数批（后期之后，不被调色吃对比）；DOM 池只在回退时用
    const domNum = dom.num;
    dom.num = (x, y, val, key, cls, big, delay) => {
      const w = worldOf();
      if (!w || !w.active()) return domNum(x, y, val, key, cls, big, delay);
      const label = cls.indexOf('is-label') >= 0;
      const kind = label ? 'label' : cls.indexOf('is-block') >= 0 ? 'block' : cls.indexOf('is-hurt') >= 0 ? 'hurt' : 'dmg';
      const col = !label ? null : cls.indexOf('ts-p1') >= 0 ? '--c-p1' : cls.indexOf('ts-p2') >= 0 ? '--c-p2' : cls.indexOf('is-buff') >= 0 ? '--fx-num-buff' : cls.indexOf('is-debuff') >= 0 ? '--fx-num-debuff' : '--text';
      const dur = (label ? T.label : big ? T.numBig : T.num) * kd, d0 = (delay > 0 ? delay : 0) * kd;
      const scale = cls.indexOf('is-det-co') >= 0 ? DET.coop.num : cls.indexOf('is-det-self') >= 0 ? DET.self.num : 1;   // 引爆两套的跳字字号
      w.num({ x, y, text: val, key, kind, big: !!big, small: cls.indexOf('is-small') >= 0, scale, col, dur, delay: d0, ease: numEase });
      // 和 DOM 版的 WAAPI 一样算进 fx 的忙（节拍 / idle）：走 fx 自己的虚拟时钟（隐藏暂停、慢放同速）
      stats.gpuNums = (stats.gpuNums || 0) + 1;
      const g0 = gen;
      sched.at(d0 + dur, () => { if (g0 === gen) checkIdle(); });
    };

    // 令牌只在这里读一次（契约 §8 / tokens.css 头注释）
    const cs = computed();
    const px = (name, d) => { const v = cs ? parseFloat(tok(cs, name)) : NaN; return v === v ? v : d; };
    const jit = px('--fx-jitter', 2), sh = px('--fx-shake', 6), big = px('--fx-shake-big', 10);
    shakeKf[1] = jit > 0 ? shakeFrames(jit) : null;
    shakeKf[2] = sh > 0 ? shakeFrames(sh) : null;
    shakeKf[3] = big > 0 ? shakeFrames(big) : null;
    const w = env.win;
    reduced = !!(w && w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches);
    blockWord = kwName('block', '格挡');
    detWord = kwName('det', '引爆');   // KEYWORDS 的键是 det（原来写成 detonate，永远落到字面回退）

    sched.setConsumer(frameFx);
    sched.hooks.pause = () => { if (dom) dom.pauseAll(); };
    sched.hooks.resume = () => { if (dom) dom.resumeAll(); };
    sched.hooks.rate = (r) => { if (dom) dom.setRate(r); const w = worldOf(); if (w) w.setRate(r); };
    sched.hooks.stop = onLoopStop;
    sched.hooks.fired = checkIdle;
    if (doc.addEventListener) doc.addEventListener('visibilitychange', onVis);
    if (w && w.addEventListener) w.addEventListener('resize', onResize);
    if (doc.hidden) sched.pause();
  }

  /* ---------- GPU 特效层（全局舞台在时） ---------- */
  let lastVm = null;
  const charCache = {}, knownUnits = new Set(), seenUnits = new Set();
  const NAME_CHAR = new Map();
  for (const k in CHARACTERS) if (CHARACTERS[k] && CHARACTERS[k].name) NAME_CHAR.set(CHARACTERS[k].name, k);
  /** 出牌人的角色键（起始牌按它换主题与弹道）：开战配置的 chars → 战斗状态里的名字 → 席位缺省（1P 露缇亚、2P 菲尔）。 */
  function charOf(pid) {
    if (charCache[pid]) return charCache[pid];
    let ch = null;
    try { const c = ctx && (typeof ctx.config === 'function' ? ctx.config() : ctx.config); ch = (c && c.chars && c.chars[pid]) || null; } catch (e) { /* 没有配置 */ }
    if (!ch) { const p = lastVm && lastVm.state && lastVm.state.players && lastVm.state.players[pid]; if (p && p.name) ch = NAME_CHAR.get(p.name) || null; }
    return (charCache[pid] = ch || (pid === 'p1' ? 'lutia' : 'gunner'));
  }
  const host = {
    anchor(ref, part, out) {
      const sv = ctx && ctx.services;
      const pt = part === 'muzzle2' ? 'muzzle' : part;   // 游戏里普通攻击只用朝敌的前手枪（演员接入说明）
      if (sv && sv.anchor) { const a = sv.anchor(ref, pt, out); return !!a && a.x === a.x && a.y === a.y; }
      const a = anchorOf(ref, pt === 'hit' || pt === 'muzzle' ? 'chest' : pt, lastVm);
      if (!a) return false;
      out.x = a.x; out.y = a.y; return true;
    },
    scale: (ref) => scaleOf(ref, lastVm), face: (ref) => faceOf(ref, lastVm),
    cardDef: (id) => cardDef(id), charOf,
    /** 敌人的种类键（jelly / spore / crystal …）：敌人出手命中按种类换样式（特效 v2）。 */
    unitKey(ref) { const st = lastVm && lastVm.state; if (st && st.enemies) for (const e of st.enemies) if (e.id === ref) return e.key || null; return null; },
    /** 敌人当前的意图（出手那一刻还在，出手完才置空）：敌人出招的预兆按它锁定点名的人。 */
    intentOf(ref) { const st = lastVm && lastVm.state; if (st && st.enemies) for (const e of st.enemies) if (e.id === ref) return e.intent || null; return null; },
    foes() { const st = lastVm && lastVm.state, out = []; if (st && st.enemies) for (const e of st.enemies) if (e.alive) out.push(e.id); return out; },
    allies() { const st = lastVm && lastVm.state, out = []; for (const pid of ['p1', 'p2']) { const p = st && st.players && st.players[pid]; if (p && !p.down) out.push(pid); } return out; },
    light(o) { const g = gsv && globalThis.__tsStage; if (g && g.light) g.light(o); },
    stageLights: true,
    shake(lv) { doShake(lv); },
    hitStop: (t) => (HIT[t] ? HIT[t].stop : 0),
    lead: T.shotLead / 1000,
    report: (e) => report(e),
  };
  /** 找全局舞台的特效引擎（stage 模块建舞台；第一次 play / update 时找，没有就留旧路径）。 */
  function ensureGpu() {
    if (player || !enabled) return !!player;
    const g = globalThis.__tsStage;
    if (!g || g.disposed || !g.ok || !g.vfx) return false;
    gsv = g.vfx;
    gsv.setAnchor((ref, part, out) => host.anchor(ref, part, out));
    gsv.setScale((ref) => scaleOf(ref, lastVm));
    try { if (new URLSearchParams(globalThis.location ? globalThis.location.search : '').get('vfxlook') === 'v3') gsv.look = 'v3'; } catch (e) { /* 没有地址栏（node） */ }   // 特效精修小样开关：?vfxlook=v3（缺省 v2 = 现状）
    player = createVfxPlayer(gsv, host);
    return true;
  }
  /** 常驻附着：按呈现状态把灼烧层数 / 星痕 / 易伤 / 虚弱 / 格挡推给 vfx（值没变不动；零 DOM 写入）。
   *  凛的冰系（冻伤 / 冻结 / 霜铠）只在世界层在画（gpuIce）时交给 vfx；否则传 0，由 ice_dom 的 DOM 回退画。 */
  function syncUnits(vm, gpuIce) {
    const st = vm && vm.state;
    if (!player || !st) return;
    let changed = false;
    seenUnits.clear();
    if (st.enemies) for (const e of st.enemies) {
      if (!e || !e.id) continue;
      if (!e.alive) continue;
      seenUnits.add(e.id);
      const m = e.marks || {};
      if (gsv.setUnit(e.id, { burn: e.burn | 0, p1: m.p1 | 0, p2: m.p2 | 0, vuln: e.vuln | 0, weak: e.weak | 0, block: e.block | 0, ward: +e.ward || 0, dazed: e.dazed ? 1 : 0,
        frost: gpuIce ? e.frost | 0 : 0, frozen: gpuIce && e.frozen ? 1 : 0 })) changed = true;   // ward / dazed：v1.8 首领星障 % / 失衡；frost / frozen：凛的冻伤 / 冻结
    }
    for (const pid of ['p1', 'p2']) {
      const p = st.players && st.players[pid];
      if (!p || p.down) continue;
      seenUnits.add(pid);
      if (gsv.setUnit(pid, { vuln: p.vuln | 0, weak: p.weak | 0, block: p.block | 0, armor: gpuIce ? p.armor | 0 : 0 })) changed = true;   // armor：霜铠
    }
    for (const r of knownUnits) if (!seenUnits.has(r)) { gsv.setUnit(r, null); changed = true; }
    knownUnits.clear(); for (const r of seenUnits) knownUnits.add(r);
    if (changed) { const g = globalThis.__tsStage; if (g && g.kick) g.kick(); }
  }

  /* —— 凛的冰系状态：世界层在画 → GPU（vfx.setUnit）；不在画 → DOM 回退（ice_dom）。世界层开关变化时按上次的呈现状态重排一次 —— */
  let iceWorld = null, iceOff = null;
  function watchWorld(w) {
    if (w === iceWorld) return;
    if (iceOff) { iceOff(); iceOff = null; }
    iceWorld = w;
    if (w && w.onActive) iceOff = w.onActive(() => { if (lastVm) update(lastVm); });
  }
  const iceList = [];
  function iceStates(vm) {
    const st = vm && vm.state;
    iceList.length = 0;
    if (!st) return iceList;
    if (st.enemies) for (const e of st.enemies) if (e && e.id && e.alive && ((e.frost | 0) > 0 || e.frozen)) iceList.push({ ref: e.id, frost: e.frost | 0, frozen: e.frozen ? 1 : 0, armor: 0 });
    for (const pid of ['p1', 'p2']) { const p = st.players && st.players[pid]; if (p && !p.down && (p.armor | 0) > 0) iceList.push({ ref: pid, frost: 0, frozen: 0, armor: p.armor | 0 }); }
    return iceList;
  }
  function icePlace(ref) {
    const c = anchorOf(ref, 'chest', lastVm), f = anchorOf(ref, 'foot', lastVm);
    if (!c || !f) return null;
    const h = anchorOf(ref, 'head', lastVm), fh = h ? Math.max(60, f.y - h.y) : 200, s = Math.max(0.7, Math.min(1.8, fh / 200)) * (h ? 1 : scaleOf(ref, lastVm));
    return { x: c.x, y: c.y, s, foot: Math.max(20, f.y - c.y) / s };
  }

  /** fx 没有停留在屏幕上的 DOM（冰系状态的 DOM 回退除外：只在层数 / 站位变化时写）：常驻状态推给 GPU 特效层。 */
  function update(vm) {
    if (!vm) return;
    lastVm = vm;
    const gpu = ensureGpu(), w = worldOf(), gpuIce = gpu && !!(w && w.active());
    watchWorld(w);
    if (gpu) syncUnits(vm, gpuIce);
    if (ice) ice.sync(gpuIce ? null : iceStates(vm), icePlace);
  }

  function play(ev, vm) {
    if (!dom || !enabled || !ev || !vm || !(vm.speed > 0)) return RESOLVED;
    lastVm = vm;
    if (ev.type === EV.BATTLE_START) { detPend = null; for (const k in charCache) delete charCache[k]; if (gsv) { gsv.clearUnits(); gsv.clear(); knownUnits.clear(); } }
    ensureGpu();
    const h = HANDLERS[ev.type];
    if (!h) return RESOLVED;
    kd = 1 / vm.speed;
    dom.setKd(kd);
    let beat = 0;
    try { beat = h(ev, vm) || 0; } catch (e) { report(e); beat = 0; }
    if (beat && typeof beat.then === 'function') return beat;   // 等切入这类不定长的节拍（合体技预兆）
    return beat > 0 ? sched.wait(beat * kd) : RESOLVED;
  }

  /** 清场：取消全部特效、立刻结束等待中的节拍（重开 / 整份同步时由控制器调用）。 */
  function clear() {
    gen++;
    if (dom) dom.cancelAll();
    parts.clear();
    sched.halt();
    sched.flush();
    cur.uid = null; cur.pid = null; cur.fx = 'slash'; cur.beamTo = null;
    for (const k in lblStack) delete lblStack[k];
    if (player) player.clear();
    if (gsv) gsv.clear();
    { const w = worldOf(); if (w) w.clearNums(); }
    checkIdle();
  }

  function destroy() {
    cutGate.detach();
    clear();
    sched.dispose();
    const doc = env.doc, w = env.win;
    if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVis);
    if (w && w.removeEventListener) w.removeEventListener('resize', onResize);
    if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
    if (gsv) { gsv.clearUnits(); gsv.clear(); }
    if (iceOff) { iceOff(); iceOff = null; } iceWorld = null;
    if (ice) ice.destroy();
    gsv = null; player = null; knownUnits.clear();
    layer = null; dom = null; cv = null; g = null; world = null; ctx = null; ice = null;
    sprites.length = 0;
    const ws = idleWaiters.splice(0);
    for (let i = 0; i < ws.length; i++) ws[i]();
  }

  /**
   * fx 自己的慢放倍率（调试 / 看特效细节用）：k = 4 → 特效慢 4 倍；在播的特效立即跟着变慢。
   * 注意：只作用于 fx；全局慢放（四个模块一起）走 vm.speed（例如 ?speed=0.25）。返回当前倍率。
   */
  function setSlowmo(k) {
    if (k > 0) { slow = k; sched.setRate(1 / k); }
    return slow;
  }

  /** 全部特效（含尾巴）播完时 resolve。 */
  function idle() {
    if (!busyNow()) return RESOLVED;
    return new Promise((r) => { idleWaiters.push(r); });
  }

  /** 调试 / 测试：当前活动情况（"待机零循环"断言用：loop 与 raf 都应为 false）。 */
  function active() {
    return {
      anims: dom ? dom.active() : 0, particles: parts.count(), travelers: parts.travelers(),
      timers: sched.pending(), loop: sched.running(), raf: sched.rafPending(), paused: sched.paused(),
    };
  }

  return {
    mount, update, play, destroy, stats,
    clear, idle, active, setSlowmo,
    /** 测试 / 自检：冰系状态 DOM 回退正在显示的元素。 */
    iceShown() { return ice ? ice.shown() : []; },
    slowmo() { return slow; },
    enabled() { return enabled; },
  };
}
