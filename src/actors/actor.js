/* 演员实例（A 运行时岗）：姿势 = 待机层 + 动作层（动作模块）+ 前冲位移 + 贴地 + 弹簧；表情轨道、眨眼、命中顿帧、闪白、残影、影子。
 * 规格：doc/twin-spire/dev/演员系统_v1.md §4；对外接口见 contracts.js §4 Actor。只由 renderer.js 创建（spawn）。
 *
 * 时间：
 *   at = 动作墙钟（× 速度 × rate），pt = 姿势时间（命中顿帧 stop 秒里冻结在 hit），gt = 待机时钟（顿帧时也冻结）。
 *   Promise 在 at 越过 hit 的那一帧兑现 'hit'（没有 hit 的动作在结束时兑现 'end'），被打断 / 销毁 / dispose 兑现 'cut'——绝不悬空。
 * 前冲（近战 attack 的 dx / dy）：运行时扣掉动作自带的前移量（命中帧时根骨骼的平移），差额按"根骨骼朝前推进的进度"补上；
 *   x 写进根骨骼平移（弹簧、残影跟着走），y 走视图偏移（不干扰贴地求解）。动作结束后停在前冲位置（lunged），playAction('move') 回位。
 * 每帧零分配：姿势 / 矩阵 / 顶点都是 spawn 时预分配的 Float32Array；锚点写进 out。
 * 生动性层（统一渲染 v1，2026-11-20）：都叠在待机 / 动作之上，只用现有骨骼，不加图：
 *   react('aim', {on, x, y})   备战姿：身体前倾、头朝目标、髋下沉（膝盖由贴地反解自然弯）；进出各约 0.3 秒缓动，到位后只随待机走
 *   react('glance', {x, y})    看搭档一眼 + 点头（1.2 秒一次性；点头那一下借眨眼图闭眼）
 *   react('vitals', {low})     低血量：呼吸变重（髋 / 胸的待机幅度 ×1.7、节奏 ×1.35，约 1 秒渐变）
 *   react('mode', {name})      持续姿态（苍翼"高空"，2026-11-21）：c.mode / c.modeK 0.4 秒渐变，动作模块（beast 的 idle.p.modes）按它混合；name null = 回常态
 *   react('level', {v, snap?}) 连续量（第二幕技术美术 2026-11-21：千灯灯数 / 衡的秤倾）：c.level 按 LEVEL_RATE 线性逼近 v，动作模块（beast 的 idle.p.levels）按它混合；省电 / 速度 0 直接到位
 *   星潮风：托管模式下舞台给 host.wind(x, y, 迟滞, 幅度)，作为弹簧骨骼（头发 / 披风 / 马尾）的目标转角，每个实例幅度、迟滞按种子错开。
 */
import { LOOP } from './contracts.js';
import { resetPose, poseToSkin, createInstance, skinMesh } from './mesh_rig.js';
import { solveLegs } from './motions/kit.js';
import { jitterOf, instanceUniforms, shapeScales, NO_JITTER } from './variant/compile.js';

const AFT_DT0 = 0.045, AFT_DT1 = 0.09;                 // 残影落后本体的姿势时间（秒）
const GHOST_R = 196 / 255, GHOST_G = 222 / 255, GHOST_B = 1, GHOST_A = 0.55;   // 残影 = 原色往星光蓝白里压 55%（骨骼试水 AFT_TINT）
const DOWN_R = 0.62, DOWN_G = 0.74, DOWN_B = 1, DOWN_A = 0.35;                  // 星魂的冷色调（运行时统一加；上浮 / 半透明由动作模块做）
const SHD_BASE = 1 / 1.2;                                // 软影贴图比原值浓 20%，平时按 1/1.2 画（骨骼试水）
const NO_FACE = -1, AUTO_FACE = -2;
const GLANCE_S = 1.2;                                    // 看一眼 + 点头的总时长
const LEAN_RATE = 7, BREATH_RATE = 1.5;
const LEVEL_RATE = 2.8;                                // 连续量 react('level') 每秒走几格（千灯 8 → 0 约 2.9 秒、一盏约 0.36 秒）
const MODE_S = 0.4;                                     // 持续姿态（高空）进出的渐变时长（秒）                  // 前倾 / 呼吸变重的渐变速率（1/秒）
const DEG = Math.PI / 180;

const clamp01 = (u) => (u < 0 ? 0 : u > 1 ? 1 : u);
const smooth = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const easeInOutSine = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);

/** 字符串 → 32 位种子（FNV-1a）。 */
export function seedOf(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * 建一个演员实例。host = 渲染器内部接口：
 *   { speed(): number, live(): boolean（活动且速度 > 0）, kick(), remove(actor), report(e), warn(msg), view: { pk, rx, ry }, shadowMesh }
 */
export function createActor(host, tpl, opts = {}) {
  const nb = tpl.nb, np = tpl.np, ns = tpl.ns, R0 = tpl.R0, motion = tpl.motion;
  const ref = opts.ref != null ? String(opts.ref) : tpl.id;
  const seed = (opts.seed != null ? opts.seed >>> 0 : seedOf(tpl.id + '/' + ref)) || 1;

  // —— 敌人变体（src/actors/variant，技术美术 2026-11-21）：spawn 时按模板外观 + 个体种子定下体型骨骼缩放、整体缩放、节奏和着色参数，帧里只读 ——
  //    个体微差只给普通敌人 / 部件（首领、主角不抖）；vseed / vslot / vn 由 stage 按"战斗种子 + 族名"、族内序号、族内只数给（联机两端一致）。
  const VAR = {
    tv: tpl.var || null, j: NO_JITTER, U: null, bs: null, k: 1, t: 1, vd: { U: null, mask: null, patOff: false },
  };
  function setVariant(compiled, jit) {
    const tv = VAR.tv;
    if (!tv) return;
    const cp = compiled || tv.compiled;
    if (jit) VAR.j = jit;
    if (!VAR.U) VAR.U = { RA: new Float32Array(16), RB: new Float32Array(16), P: new Float32Array(16), ver: 0 };
    instanceUniforms(cp, VAR.j, VAR.U); VAR.U.ver++;
    const sh = shapeScales(cp, VAR.j, tv.spec, tpl.B, tpl.nb);
    VAR.bs = sh.bs; VAR.k = Math.max(0.85, Math.min(1.15, sh.scale)); VAR.t = cp.tempo * VAR.j.tempo;
    VAR.vd.U = VAR.U;
  }
  if (VAR.tv) {
    const jit = tpl.kind === 'enemy' && tpl.cls !== 'B' && opts.vseed != null ? jitterOf(opts.vseed >>> 0, opts.vslot | 0, Math.max(1, opts.vn | 0)) : NO_JITTER;
    setVariant(null, jit);
  }

  // —— 预分配 ——
  const P = new Float32Array(nb * 5), W = new Float32Array(nb * 6);
  const P2 = new Float32Array(nb * 5), GW = new Float32Array(2 * nb * 6);
  const GW0 = GW.subarray(0, nb * 6), GW1 = GW.subarray(nb * 6);   // 两个残影的骨骼矩阵（预建视图，帧里不再 subarray）
  const SS = new Float64Array(Math.max(1, ns) * 8);
  const VIEW = new Float32Array(6);
  const inst = tpl.parts.map((p) => createInstance(p.mesh));
  const binst = tpl.batches ? tpl.batches.map((b) => createInstance(b.mesh)) : null;
  const finst = tpl.faces.mesh.map((m, f) => (m === tpl.parts[tpl.faces.part[f]].mesh ? null : createInstance(m)));
  const ginst = [tpl.parts.map((p) => (p.after ? createInstance(p.mesh) : null)), tpl.parts.map((p) => (p.after ? createInstance(p.mesh) : null))];
  const shInst = host.shadowMesh ? createInstance(host.shadowMesh) : null;
  const SHW = new Float32Array(6);
  const seq = new Int16Array(64);                       // 眨眼序列（按 blink.fps 的帧 → 表情下标）
  let seqN = 0;
  const bl = tpl.faces.blink;
  if (bl) {
    const fr = bl.frames;
    if (fr && fr.length) for (const [name, n] of fr) { const f = tpl.faces.fi[name]; for (let k = 0; k < n && seqN < 64; k++) seq[seqN++] = f === undefined ? NO_FACE : f; }
    else if (tpl.faces.fi.blink !== undefined) { const n = Math.max(1, Math.round(bl.dur * bl.fps)); for (let k = 0; k < n && seqN < 64; k++) seq[seqN++] = tpl.faces.fi.blink; }
  }

  // 动作模块上下文（同一个对象反复复用）
  const c = {
    rig: tpl.rig, B: tpl.B, K: tpl.K, phase: ((seed % 9973) / 9973) * 10,
    dx: 0, dy: 0, aimX: NaN, aimY: NaN, heavy: false, blocked: false, state: 'idle', act: '',
    out: { air: 0, flash: 0, alpha: 1, ghost0: 0, ghost1: 0 },
    mode: null, modeK: 0, modeAir: 0,   // 持续姿态（react('mode')，苍翼高空）：动作模块按 c.mode / c.modeK 混合
    level: 0,                           // 连续量（react('level')，千灯灯数 / 衡的秤倾，第二幕技术美术 2026-11-21）：动作模块按 idle.p.levels 混合
    // 运行时字段（kit 用）
    BX: tpl.BX, BY: tpl.BY, TX: tpl.TX, TY: tpl.TY, legs: tpl.legs, R0, legsDone: false, drop: 0, knee: 0,
  };

  // —— 状态 ——
  const S = {
    placed: false, fx: 0, fy: 0, s: 1, face: 1, figH: 0, u: 0.1, flip: tpl.faceDrawn,
    state: 'idle', visible: true, alpha: 1, broken: false, destroyed: false,
    gt: 0, hot: 0, rs: seed,
    // 动作
    act: null, fn: null, at: 0, pt: 0, rate: 1, gen: 0, hitFired: false, startAt: -1,
    resolve: null, settled: true, onHit: null, onEnd: null,
    // 前冲：offset = base + delta × progress(pt)；hold = 动作结束后停住的位置
    baseX: 0, baseY: 0, dX: 0, dY: 0, prog: 0, rMin: 0, rHit: 0, tMin: 0, travelOn: false, offX: 0, offY: 0,
    // 表情
    faceMode: AUTO_FACE, expr: NO_FACE, blinkT: -1, blinkAt: 0, dbl: false, carry: null, carryT: -1,
    // 闪白 / 着色
    flT: -1, flPeak: 0, flDur: 0.1, tR: 0, tG: 0, tB: 0, tA: 0,
    // 生动性层：备战前倾、看一眼、呼吸变重
    lean: 0, leanTo: 0, aimX: NaN, aimY: NaN, glT: -1, glX: 0, glY: 0, glNod: false, breath: 0, breathTo: 0,
    mode: null, modeTo: null, modeK: 0,   // 持续姿态：modeK 0.4 秒线性渐变；换姿态先退到 0 再进新的
    level: 0, levelTo: 0,                 // 连续量：按 LEVEL_RATE 线性逼近（一格 ≈ 0.35 秒，千灯一盏一盏地灭）
    bx0: 0, by0: 0, bx1: 0, by1: 0,
    // 本帧输出
    oFlash: 0, oAlpha: 1, g0: 0, g1: 0, downK: 0, air: 0, shX: 0, shW: 0, shA: 0, drawn: false,
  };
  if (bl) S.blinkAt = bl.min + bl.range * rng();
  // 星潮风：每个实例的幅度 0.7–1.3、迟滞 0–0.35 秒（按种子，同种怪也不同步）
  const windAmp = 0.7 + 0.6 * (((seed >>> 8) % 1000) / 1000), windLag = 0.35 * (((seed >>> 3) % 997) / 997);
  let windNow = 0;
  const BN = tpl.B;
  const iHip = BN.hip !== undefined ? BN.hip * 5 : -1, iChest = BN.chest !== undefined ? BN.chest * 5 : -1, iHead = BN.head !== undefined ? BN.head * 5 : -1;
  const canLean = iChest >= 0 && iHead >= 0;
  // 备战时武器跟着起势（有这些骨骼才动）：火枪少女前手抬枪、露缇亚剑尖微抬
  const iArmF = BN.armLF !== undefined ? BN.armLF * 5 : -1, iGun = BN.gunL !== undefined ? BN.gunL * 5 : -1, iSword = BN.sword !== undefined ? BN.sword * 5 : -1;
  const idleWaiters = [];

  function rng() { S.rs = (Math.imul(S.rs, 1103515245) + 12345) & 0x7fffffff; return S.rs / 0x7fffffff; }

  /* ───────── 姿势 ───────── */
  const actFn = (A) => (A ? tpl.fns[A.name] || null : null);

  /** 前冲进度（0..1，姿势时间 t 的纯函数）。rootTx = 动作层给的根骨骼平移（未加前冲）。 */
  function progress(A, t, rootTx) {
    if (!S.travelOn) return 0;
    if (A.travel) return smooth(A.travel[0], A.travel[1], t);
    if (A.name === 'move' || A.hit < 0) return easeInOutSine(clamp01(t / A.dur));
    if (t >= A.hit) return 1;
    const span = S.rHit - S.rMin;
    // 先后撤再前冲：后撤段（根骨骼走到最低点之前）进度恒为 0，否则 t = 0 的进度 = −rMin / 跨度 > 0，
    // 第 0 帧人先瞬移一段再退回（露缇亚 dx 400 时 39.6 设计 px，坑 PA84 / PA88）。最低点处 root = rMin，进度从 0 连续起步。
    if (span > 1) return t <= S.tMin ? 0 : clamp01((rootTx - S.rMin) / span);
    return smooth(A.hit * 0.3, A.hit, t);
  }

  /** 求一套姿势：P ← 待机 + 动作 + 前冲 x + 贴地；W ← 世界矩阵。返回本次的前冲进度。不含弹簧。 */
  function pose(Pd, Wd, gtime, A, t) {
    resetPose(Pd);
    const o = c.out;
    o.air = 0; o.flash = 0; o.alpha = 1; o.ghost0 = 0; o.ghost1 = 0;
    c.legsDone = false; c.state = S.state; c.act = A ? A.name : '';
    motion.idle(Pd, gtime + c.phase, c);
    if (S.breath > 0.001) breathe(Pd, 1 + 0.7 * S.breath);
    const fn = actFn(A);
    if (fn) fn(Pd, t, c);
    if (VAR.bs) { const bs = VAR.bs; for (let i = 0; i < nb; i++) { Pd[i * 5 + 3] *= bs[i * 2]; Pd[i * 5 + 4] *= bs[i * 2 + 1]; } }   // 变体体型
    if (canLean && (S.lean > 0.001 || S.glT >= 0)) react3(Pd);
    let pr = 0;
    if (A && S.travelOn) {
      pr = progress(A, t, Pd[R0 + 1]);
      Pd[R0 + 1] += (S.baseX + S.dX * pr) / (S.flip * S.u);
    } else if (S.baseX !== 0) Pd[R0 + 1] += S.baseX / (S.flip * S.u);
    if (!c.legsDone) solveLegs(Pd, c);
    poseToSkin(tpl.skel, Pd, Wd);
    return pr;
  }

  /** 低血量：把髋 / 胸的待机量放大 k 倍（此时 Pd 里只有待机层）。 */
  function breathe(Pd, k) {
    for (let n = 0; n < 2; n++) {
      const o = n ? iChest : iHip;
      if (o < 0) continue;
      Pd[o] *= k; Pd[o + 1] *= k; Pd[o + 2] *= k; Pd[o + 3] = 1 + (Pd[o + 3] - 1) * k; Pd[o + 4] = 1 + (Pd[o + 4] - 1) * k;
    }
  }
  /** 备战前倾 + 看一眼 / 点头（叠加在动作之上；角度正 = 顺时针，fw = 图里朝前的方向）。 */
  function react3(Pd) {
    const fw = tpl.faceDrawn, L = S.lean;
    if (L > 0.001) {
      let tilt = 0;
      if (Number.isFinite(S.aimX)) {
        const hx = S.fx + S.offX, hy = S.fy + S.offY - S.figH * S.s * 0.8;
        tilt = Math.atan2(S.aimY - hy, Math.max(40, Math.abs(S.aimX - hx)));
        tilt = Math.max(-0.2, Math.min(0.2, tilt)) * 0.5;
      }
      Pd[iChest] += fw * 4.2 * DEG * L;
      Pd[iHead] += fw * (2.2 * DEG + tilt) * L;
      if (iHip >= 0) Pd[iHip] += fw * 1.6 * DEG * L;
      if (tpl.legs.length) Pd[R0 + 2] += 9 * L;            // 下压量 D（ref px）：贴地反解后两膝微屈 ≈ 备战
      if (iArmF >= 0) Pd[iArmF] -= fw * 0.12 * L;
      if (iGun >= 0) Pd[iGun] -= fw * 0.05 * L;
      if (iSword >= 0) Pd[iSword] -= fw * 0.1 * L;
    }
    if (S.glT >= 0) {
      const t = S.glT;
      // 0–0.25 转头（搭档在身后 = 抬头后仰一点，在身前 = 低头看一点）→ 停 → 0.55–0.82 点头 → 0.8–1.2 回正
      const back = (S.glX - (S.fx + S.offX)) * S.face < 0 ? 1 : -1;
      const turn = smooth(0, 0.25, t) * (1 - smooth(0.8, GLANCE_S, t));
      const nod = smooth(0.55, 0.66, t) * (1 - smooth(0.66, 0.82, t));
      Pd[iHead] += fw * (-back * 7 * DEG * turn + 9 * DEG * nod);
      Pd[iChest] += fw * (-back * 2.5 * DEG * turn + 2 * DEG * nod);
    }
  }

  /** 二级运动（弹簧）：骨骼试水 stepSprings 的移植。dt = 姿势时间增量（顿帧时 0：不积分，但当前摆角照样叠上）。 */
  function stepSprings(dt) {
    const spr = tpl.spr, PAR = tpl.PAR, BX = tpl.BX, BY = tpl.BY, TX = tpl.TX, TY = tpl.TY;
    if (dt <= 0) { for (let s = 0; s < ns; s++) P[spr[s * 5] * 5] += SS[s * 8]; return; }
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    const wth = -S.flip * windNow;                        // 屏幕上"往外吹"→ 图里的转角（垂下的骨骼顺时针 = 末端往 −x）
    for (let s = 0; s < ns; s++) {
      const b = spr[s * 5], kk = spr[s * 5 + 1], cc = spr[s * 5 + 2], gain = spr[s * 5 + 3], lim = spr[s * 5 + 4];
      const wTq = wth ? kk * wth * (lim / 0.3) : 0;     // 风 = 弹簧目标角（硬、限幅小的骨骼动得少）
      const q = PAR[b] * 6, o = s * 8;
      const pa = Math.atan2(W[q + 1], W[q]);
      const jx = W[q] * BX[b] + W[q + 2] * BY[b] + W[q + 4], jy = W[q + 1] * BX[b] + W[q + 3] * BY[b] + W[q + 5];
      if (!SS[o + 7]) { SS[o + 2] = pa; SS[o + 3] = jx; SS[o + 4] = jy; SS[o + 5] = SS[o + 6] = 0; SS[o + 7] = 1; }
      let dpa = pa - SS[o + 2]; if (dpa > Math.PI) dpa -= 2 * Math.PI; else if (dpa < -Math.PI) dpa += 2 * Math.PI;
      const wp = dpa / dt, vx = (jx - SS[o + 3]) / dt, vy = (jy - SS[o + 4]) / dt;
      const ax = (vx - SS[o + 5]) / dt, ay = (vy - SS[o + 6]) / dt;
      SS[o + 2] = pa; SS[o + 3] = jx; SS[o + 4] = jy; SS[o + 5] = vx; SS[o + 6] = vy;
      const lx = TX[b] - BX[b], ly = TY[b] - BY[b], rx = W[q] * lx + W[q + 2] * ly, ry = W[q + 1] * lx + W[q + 3] * ly;
      const tau = Math.max(-60, Math.min(60, (-(rx * ay - ry * ax) / (rx * rx + ry * ry || 1)) * gain));
      let th = SS[o], om = SS[o + 1];
      for (let k = 0; k < n; k++) {
        const rel = om - wp;
        om += (-kk * th - cc * rel + tau + wTq) * h;
        th += (om - wp) * h;
        if (th > lim) { th = lim; if (om - wp > 0) om = wp; } else if (th < -lim) { th = -lim; if (om - wp < 0) om = wp; }
      }
      SS[o] = th; SS[o + 1] = om;
      P[b * 5] += th;
    }
  }

  /* ───────── 表情 ───────── */
  function trackFace(tr, t) {
    if (!tr) return NO_FACE;
    let id = null;
    for (let i = 0; i < tr.length && t >= tr[i][0] - 1e-6; i++) id = tr[i][1];
    if (id === null) return NO_FACE;
    const f = tpl.faces.fi[id];
    return f !== undefined && tpl.faces.img[f] ? f : NO_FACE;
  }
  function faceAt() {
    if (S.faceMode !== AUTO_FACE) return S.faceMode >= 0 && !tpl.faces.img[S.faceMode] ? NO_FACE : S.faceMode;
    if (S.act) return trackFace(S.act.face, S.pt);
    if (S.carryT >= 0) return trackFace(S.carry.face, S.carryT);
    if (S.blinkT >= 0 && seqN) { const f = seq[Math.min(seqN - 1, Math.round(S.blinkT * bl.fps))]; return f >= 0 && tpl.faces.img[f] ? f : NO_FACE; }
    return NO_FACE;
  }
  function stepBlink(d) {
    if (!bl || !seqN) return;
    if (S.blinkT >= 0) { S.blinkT += d; if (Math.round(S.blinkT * bl.fps) >= seqN) S.blinkT = -1; }
    if (S.blinkT < 0 && S.gt >= S.blinkAt) {
      const can = !S.act && S.carryT < 0 && S.state === 'idle';
      if (can) S.blinkT = 0;
      if (can && !S.dbl && rng() < bl.double) { S.dbl = true; S.blinkAt = S.gt + bl.gap; }
      else { S.dbl = false; S.blinkAt = S.gt + bl.min + bl.range * rng(); }
    }
  }

  /* ───────── 动作生命周期 ───────── */
  function callback(fn) {
    if (!fn) return;
    try { fn(api); } catch (e) { host.report(e, null); }
  }
  /** 兑现当前 Promise（只一次）。 */
  function settle(v) {
    if (S.settled) return;
    S.settled = true;
    const r = S.resolve; S.resolve = null;
    if (r) r(v);
  }
  function fireHit(v) {
    if (S.hitFired) return;
    S.hitFired = true;
    const g = S.gen, cb = S.onHit;
    settle(v);
    callback(cb);
    return g === S.gen;
  }
  function curOffset() {
    if (!S.act || !S.travelOn) return;
    const pr = S.prog;
    S.baseX += S.dX * pr; S.baseY += S.dY * pr;
    S.dX = 0; S.dY = 0; S.travelOn = false;
  }
  function resolveIdle() {
    if (S.act || !idleWaiters.length) return;
    const list = idleWaiters.splice(0);
    for (const r of list) r();
  }
  /** 结束（自然结束 / 立即兑现 / 快进）。v = 还没兑现时用的值（缺省：有 hit 的 'hit'，没有的 'end'；setActive(false) 快进传 'cut'）。 */
  function finish(v) {
    const A = S.act;
    if (!A) return;
    const g = S.gen;
    if (!S.hitFired) { if (!fireHit(v || (A.hit >= 0 ? 'hit' : 'end'))) return; }
    else settle('end');
    if (g !== S.gen) return;                             // onHit 里开了新动作
    if (S.travelOn) { S.baseX += S.dX; S.baseY += S.dY; S.dX = 0; S.dY = 0; S.travelOn = false; }
    if (A.face && A.face[A.face.length - 1][0] > A.dur + 1e-6) { S.carry = A; S.carryT = A.dur + Math.max(0, S.at - (A.dur + A.stop)); }
    S.state = A.end || S.state; S.act = null; S.fn = null; S.at = 0; S.pt = 0; S.hot = LOOP.SETTLE_S; S.blinkT = -1;
    const cb = S.onEnd; S.onEnd = null; S.onHit = null;
    callback(cb);
    if (g === S.gen) resolveIdle();
  }
  /** 打断：'cut' 兑现，停在当前前冲位置，onEnd 照常调一次。 */
  function cut() {
    if (!S.act) return;
    curOffset();
    settle('cut');
    const cb = S.onEnd; S.onEnd = null; S.onHit = null;
    S.act = null; S.fn = null; S.at = 0; S.pt = 0;
    callback(cb);
  }

  /** 动作的根骨骼前移量采样（命中帧的根平移、命中前的最小值）：只在 playAction 时调一次。 */
  function sampleReach(A, fn) {
    S.rMin = 0; S.rHit = 0; S.tMin = 0;
    if (!fn) return;
    const th = A.hit >= 0 ? A.hit : A.dur * 0.5;
    let mn = Infinity;
    for (let i = 0; i <= 12; i++) {
      const t = (th * i) / 12;
      resetPose(P2);
      c.out.air = 0; c.legsDone = false; c.state = S.state; c.act = A.name;
      motion.idle(P2, S.gt + c.phase, c);
      fn(P2, t, c);
      const r = P2[R0 + 1];
      if (r < mn) { mn = r; S.tMin = t; }
      if (i === 12) S.rHit = r;
    }
    S.rMin = mn;
  }

  function playAction(name, o) {
    o = o || {};
    if (S.destroyed) return Promise.resolve('cut');
    let A = tpl.actions[name] || null;
    if (!A && name === 'windup' && tpl.actions.windup_auto) A = tpl.actions.windup_auto;
    if (!A && name === 'move') A = tpl.actions.move_auto;
    if (S.act) cut();
    S.gen++;
    if (name === 'idle' || !A) {
      if (!A && name !== 'idle') host.warn('[actor ' + tpl.id + '] 没有动作 ' + name + '，按 idle 处理');
      if (S.state !== 'dead') S.state = 'idle';
      host.kick();
      callback(o.onHit); callback(o.onEnd);
      resolveIdle();
      return Promise.resolve('end');
    }
    const p = new Promise((r) => { S.resolve = r; });
    S.settled = false;
    S.act = A; S.fn = actFn(A); S.at = 0; S.pt = 0; S.rate = (o.rate > 0 ? +o.rate : 1) * VAR.t; S.hitFired = false; S.startAt = host.now();
    S.onHit = o.onHit || null; S.onEnd = o.onEnd || null;
    S.carryT = -1; S.blinkT = -1;
    c.heavy = !!o.heavy; c.blocked = !!o.blocked;
    const u = S.u, fl = S.flip;
    const dx = +o.dx || 0, dy = +o.dy || 0;
    c.dx = (dx * S.face) / u; c.dy = dy / u;
    if (o.aim && Number.isFinite(o.aim.x) && Number.isFinite(o.aim.y)) {
      c.aimX = tpl.footX + (o.aim.x - (S.fx + S.baseX)) / (fl * u);
      c.aimY = tpl.footY + (o.aim.y - (S.fy + S.baseY)) / u;
    } else { c.aimX = NaN; c.aimY = NaN; }
    // 前冲：近战 attack 真冲到 dx / dy（扣掉动作自带的前移量）；move 回到原位
    S.travelOn = false; S.dX = 0; S.dY = 0; S.prog = 0;
    if ((name === 'attack' || name.startsWith('attack_')) && tpl.range === 'melee' && (dx || dy)) {   // attack_<招式>（例 attack_dive）同样前冲
      sampleReach(A, S.fn);
      const own = S.rHit * fl * u;                       // 动作自带的前移（设计 px，世界 x）
      let ex = dx - own - S.baseX;
      if (dx !== 0 && Math.sign(ex) !== Math.sign(dx - S.baseX)) ex = 0;
      S.dX = ex; S.dY = dy - S.baseY; S.travelOn = true;
    } else if (name === 'move' && (S.baseX || S.baseY)) {
      S.dX = -S.baseX; S.dY = -S.baseY; S.travelOn = true;
    }
    if (S.state === 'dead' && name !== 'revive') { finish(); return p; }
    if (!host.live()) { finish(); return p; }            // 不演（速度 0 / 渲染器停用）：立即兑现
    host.kick();
    return p;
  }

  /** 快进到结束（setActive(false) 传 'cut' / setSpeed(0) 不传）：命中回调照调，Promise 兑现。 */
  function fastForward(v) { if (S.act) finish(v); }

  /* ───────── 每帧 ───────── */
  /** 推进时间并求姿势（不画）。dt = 墙钟秒（未乘速度）。 */
  function update(dt) {
    const d = dt * host.speed();
    if (S.carryT >= 0) { S.carryT += d; const tr = S.carry.face; if (S.carryT >= tr[tr.length - 1][0] - 1e-6) { S.carryT = -1; S.carry = null; } }
    let pdt = d, hitDue = false, endDue = false;
    const A0 = S.act;
    if (A0) {
      // 首帧只取调用 playAction 后的时间。dt 已排除切后台和暂停时长。
      const firstDt = S.startAt < 0 ? dt : Math.min(dt, Math.max(0, host.now() - S.startAt) / 1000);
      const ad = firstDt * host.speed() * S.rate;
      S.startAt = -1;
      const p0 = S.pt;
      S.at += ad;
      const at = S.at, A = A0;
      S.pt = !A.stop || A.hit < 0 || at < A.hit ? at : at < A.hit + A.stop ? A.hit : at - A.stop;
      if (S.pt > A.dur) S.pt = A.dur;
      pdt = ad > 0 ? (S.pt - p0) / S.rate : 0;
      hitDue = !S.hitFired && A.hit >= 0 && at >= A.hit;
      endDue = at >= A.dur + A.stop - 1e-6;
    }
    S.gt += pdt * (1 + 0.35 * S.breath) * VAR.t;
    if (S.hot > 0) S.hot -= d;
    stepLife(d);
    if (S.flT >= 0) { S.flT += d; if (S.flT > S.flDur) S.flT = -1; }
    stepBlink(d);
    if (!(S.state === 'dead' && !S.act)) compute(pdt);
    // 先求姿势、再调回调：onHit 里 getAnchor 拿到的是命中帧的姿势
    if (A0 && S.act === A0) {
      if (hitDue) fireHit('hit');
      if (S.act === A0 && endDue) finish();
    }
  }

  /** 持续姿态渐变（0.4 秒线性）：目标变了先把旧姿态退到 0，再进新姿态。 */
  function stepMode(d) {
    const st = d / MODE_S;
    if (S.mode !== S.modeTo) {
      if (S.mode === null || S.modeK <= st) { S.mode = S.modeTo; S.modeK = S.mode === null ? 0 : Math.min(1, st); }
      else S.modeK -= st;
    } else if (S.mode !== null) S.modeK = Math.min(1, S.modeK + st);
    c.mode = S.mode; c.modeK = S.modeK;
  }

  /** 生动性层的计时：前倾 / 呼吸渐变、看一眼、星潮风。 */
  function stepLife(d) {
    if (S.mode !== S.modeTo || (S.mode !== null && S.modeK < 1)) stepMode(d);
    if (S.level !== S.levelTo) { const st = d * LEVEL_RATE; S.level = S.levelTo > S.level ? Math.min(S.levelTo, S.level + st) : Math.max(S.levelTo, S.level - st); c.level = S.level; }
    if (S.lean !== S.leanTo) {
      S.lean += (S.leanTo - S.lean) * (1 - Math.exp(-d * LEAN_RATE));
      if (Math.abs(S.lean - S.leanTo) < 0.003) S.lean = S.leanTo;
    }
    if (S.breath !== S.breathTo) {
      const st = d * BREATH_RATE;
      S.breath = S.breathTo > S.breath ? Math.min(S.breathTo, S.breath + st) : Math.max(S.breathTo, S.breath - st);
    }
    if (S.glT >= 0) {
      S.glT += d;
      if (!S.glNod && S.glT >= 0.6) { S.glNod = true; if (seqN && !S.act && S.state === 'idle') S.blinkT = 0; }
      if (S.glT >= GLANCE_S) S.glT = -1;
    }
    windNow = host.wind && ns && S.placed ? host.wind(S.fx + S.offX, S.fy + S.offY - S.figH * S.s * 0.7, windLag, windAmp) : 0;
  }

  /** 本帧姿势、弹簧、表情、影子、残影。 */
  function compute(pdt) {
    const A = S.act;
    S.prog = pose(P, W, S.gt, A, S.pt);
    const o = c.out;
    S.oFlash = o.flash; S.oAlpha = o.alpha; S.g0 = o.ghost0; S.g1 = o.ghost1;
    const air = o.air, drop = c.drop;
    S.air = air;
    if (ns) { stepSprings(pdt); poseToSkin(tpl.skel, P, W); }
    S.expr = faceAt();
    // 星魂冷色：down 动作里渐入、revive 里渐出、down 状态常驻
    S.downK = A ? (A.name === 'down' ? smooth(0, A.dur, S.pt) : A.name === 'revive' ? 1 - smooth(0, A.dur, S.pt) : S.state === 'down' ? 1 : 0) : S.state === 'down' ? 1 : 0;
    // 动作模块没有 death 姿势时，运行时按后半段淡出
    if (A && A.name === 'death' && !S.fn) S.oAlpha *= 1 - smooth(A.dur * 0.4, A.dur, S.pt);
    // 前冲 y（视图偏移）
    S.offY = A && S.travelOn ? S.baseY + S.dY * S.prog : S.baseY;
    S.offX = A && S.travelOn ? S.baseX + S.dX * S.prog : S.baseX;
    // 影子（ref 像素）：中心 = 两只鞋底中点，宽度随两脚间距；下压更深、离地更淡更小
    const legs = tpl.legs, sw0 = tpl.shadow.w;
    if (legs.length) {
      let x0 = Infinity, x1 = -Infinity;
      for (let g = 0; g < legs.length; g++) { const L = legs[g], k = L.fti * 6, x = W[k] * tpl.TX[L.fti] + W[k + 2] * tpl.TY[L.fti] + W[k + 4]; if (x < x0) x0 = x; if (x > x1) x1 = x; }
      S.shX = tpl.footX + (x0 + x1) / 2 - tpl.soleMid0;
      S.shW = (sw0 + (x1 - x0 - tpl.soleSpan0)) * (1 - Math.min(0.3, air / 500));
    } else {
      S.shX = tpl.footX + P[R0 + 1];
      S.shW = sw0 * (1 - Math.min(0.3, air / 500));
    }
    S.shA = tpl.shadow.a * Math.min(1.2, 1 + (0.13 * Math.max(0, drop)) / 30) * (1 - Math.min(0.45, air / 120));
    // 残影：回溯 0.045 / 0.09 秒的姿势（不含弹簧）
    if (A && (S.g0 > 0 || S.g1 > 0)) {
      const keepState = S.prog;
      if (S.g0 > 0) pose(P2, GW0, S.gt - AFT_DT0, A, Math.max(0, S.pt - AFT_DT0));
      if (S.g1 > 0) pose(P2, GW1, S.gt - AFT_DT1, A, Math.max(0, S.pt - AFT_DT1));
      S.prog = keepState;
    }
  }

  const flashNow = () => (S.flT >= 0 ? S.flPeak * Math.pow(Math.max(0, 1 - S.flT / S.flDur), 1.3) : 0);

  function makeView(V) {
    const u = S.u, pk = V.pk, a = pk * S.flip * u, d = pk * u;
    VIEW[0] = a; VIEW[1] = 0; VIEW[2] = 0; VIEW[3] = d;
    VIEW[4] = pk * (S.fx - V.rx) - a * tpl.footX;
    VIEW[5] = pk * (S.fy + S.offY - V.ry) - d * tpl.footY;
  }

  /** 画影子（渲染器先给全部演员画影子，再按远近画身体）。 */
  function drawShadow(R, V, img, tint) {
    if (!shInst || !S.placed || !S.visible || S.broken || (S.state === 'dead' && !S.act)) return;
    makeView(V);
    const a = S.shA * S.alpha * S.oAlpha * SHD_BASE;
    if (a <= 0.003) return;
    const w = Math.abs(VIEW[0]) * S.shW, h = w * 0.18;
    const cx = VIEW[0] * S.shX + VIEW[4], cy = VIEW[3] * tpl.footY + VIEW[5];   // 地面 y（跟前冲的 y 走，不随上浮 / 离地）
    SHW[0] = w; SHW[1] = 0; SHW[2] = 0; SHW[3] = h; SHW[4] = cx - w / 2; SHW[5] = cy - h / 2;
    skinMesh(shInst, SHW, null);
    if (tint) R.draw(shInst, img, a, 0, tint[0], tint[1], tint[2], 1); else R.draw(shInst, img, a);
  }

  /** 画身体（含残影）。 */
  function draw(R, V) {
    if (!S.placed || !S.visible || S.broken || (S.state === 'dead' && !S.act)) { S.drawn = false; return; }
    makeView(V);
    const alpha = S.alpha * S.oAlpha;
    if (alpha <= 0.003) { S.drawn = false; return; }
    S.bx0 = Infinity; S.by0 = Infinity; S.bx1 = -Infinity; S.by1 = -Infinity;
    const fl = Math.max(S.oFlash, flashNow()) * (host.flashK || 1);
    let tr = S.tR, tg = S.tG, tb = S.tB, ta = S.tA;
    if (!(ta > 0) && S.downK > 0) { tr = DOWN_R; tg = DOWN_G; tb = DOWN_B; ta = DOWN_A * S.downK; }
    // 残影（在身体后面）
    for (let g = 1; g >= 0; g--) {
      const ga = g ? S.g1 : S.g0;
      if (!(ga > 0) || !S.act) continue;
      const gi = ginst[g], off = g * nb * 6;
      for (let j = 0; j < np; j++) {
        const I = gi[j];
        if (!I) continue;
        skinMesh(I, GW, VIEW, off); grow(I.box);
        R.draw(I, tpl.parts[j].img, alpha * ga * tpl.parts[j].alpha, 0, GHOST_R, GHOST_G, GHOST_B, GHOST_A);
      }
    }
    const f = S.expr;
    const fp = f >= 0 ? tpl.faces.part[f] : -1;
    const lowQ = !!(VAR.tv && host.quality && host.quality() === 'low');   // 低画质：不画变体花纹与装饰
    const vOff = globalThis.__tsVariantOff === true;                        // 性能拆账开关（同一帧画 / 不画变体，场景 enemy_variants 用）
    const bOn = binst && !VAR.U && globalThis.__tsPartBatchOff !== true;   // 有变体着色（遮罩逐件不同）时逐件画；A/B 开关 __tsPartBatchOff
    for (let j = 0; j < np; j++) {
      const p = tpl.parts[j];
      if (bOn && j === tpl.batches[0].j0) {
        const b = tpl.batches[0], I = binst[0];
        for (let k = j; k < b.j1; k++) {
          const part = skinMesh(inst[k], W, VIEW);
          I.pos.set(part.pos, (k - j) * 8);
          grow(part.box);
        }
        R.draw(I, b.img, alpha * p.alpha, p.flash ? fl : 0, tr, tg, tb, ta);
        j = b.j1 - 1;
        continue;
      }
      if (p.deco && (vOff || (lowQ && !p.keepLow))) continue;   // 低画质不画装饰（强化亚种的头顶光环 keepLow 照画）
      let I = inst[j], img = p.img;
      if (j === fp) { img = tpl.faces.img[f]; if (finst[f]) I = finst[f]; }
      skinMesh(I, W, VIEW); grow(I.box);
      let vd = null;
      if (VAR.U && !p.deco && !vOff) { vd = VAR.vd; vd.mask = p.mask; vd.patOff = lowQ; }
      R.draw(I, img, alpha * p.alpha, p.flash ? fl : 0, tr, tg, tb, ta, vd);
    }
    S.drawn = true;
  }
  function grow(b) {
    if (b[0] < S.bx0) S.bx0 = b[0];
    if (b[1] < S.by0) S.by0 = b[1];
    if (b[2] > S.bx1) S.bx1 = b[2];
    if (b[3] > S.by1) S.by1 = b[3];
  }

  /* ───────── 对外接口 ───────── */
  function place(p) {
    if (!p) return;
    S.fx = +p.x; S.fy = +p.y; S.s = p.s > 0 ? +p.s : 1;
    if (p.face === 1 || p.face === -1) S.face = p.face;
    if (p.figH > 0) S.figH = +p.figH;
    if (!(S.figH > 0)) throw new Error('[actor ' + tpl.id + '] place 需要 figH（CHIBI.figH / ECLS[cls].figH）');
    S.u = (S.figH * S.s * tpl.fitK * VAR.k) / tpl.figRef;
    S.flip = S.face * tpl.faceDrawn;
    // 与灰盒一致：place 取消前冲保持
    S.baseX = 0; S.baseY = 0; S.dX = 0; S.dY = 0; S.travelOn = false; S.offX = 0; S.offY = 0;
    SS.fill(0);
    S.placed = true;
    host.kick();
  }
  function setState(s) {
    if (s !== 'idle' && s !== 'down' && s !== 'dead') return;
    if (S.act) {
      if ((S.act.end || S.state) === s) return;          // 正在演的动作会停在这个状态：让它演完
      cut();
    } else if (S.state === s) return;
    S.state = s; S.baseX = 0; S.baseY = 0; S.offX = 0; S.offY = 0; SS.fill(0);
    S.carryT = -1; S.blinkT = -1;
    resolveIdle();
    host.kick();
  }
  function getAnchor(name, out) {
    const a = tpl.anchors[name];
    if (!a || !S.placed) return null;
    const k = a.bi * 6, x = W[k] * a.x + W[k + 2] * a.y + W[k + 4], y = W[k + 1] * a.x + W[k + 3] * a.y + W[k + 5];
    out.x = S.fx + S.flip * S.u * (x - tpl.footX);
    out.y = S.fy + S.offY + S.u * (y - tpl.footY);
    // 脚底：y 只认地面 + 离地高度（根骨骼的 ty 是"下压量"，腿会贴地反解，锚点不该跟着沉）；星魂时留在地面
    if (name === 'foot') {
      const soul = S.state === 'down' || (S.act && (S.act.name === 'down' || S.act.name === 'revive'));
      out.y = S.fy + S.offY - (soul ? 0 : S.air * S.u);
    }
    return out;
  }
  /** 静止站位下的锚点（绑定姿势 = 生图原样，不含待机 / 动作 / 前冲）：战场摆意图牌、星痕牌这类"跟站位走、不跟动作走"的东西用。写进 out，不分配。 */
  function restAnchor(name, out) {
    const a = tpl.anchors[name];
    if (!a || !S.placed) return null;
    out.x = S.fx + S.flip * S.u * (a.x - tpl.footX);
    out.y = S.fy + S.u * (a.y - tpl.footY);
    return out;
  }
  function bounds(out) {
    const V = host.view;
    if (!S.drawn) {                                       // 还没画过（或隐藏）：按当前姿势现蒙皮一次
      makeView(V);
      for (let j = 0; j < np; j++) skinMesh(inst[j], W, VIEW);
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let j = 0; j < np; j++) { const b = inst[j].box; if (b[0] < x0) x0 = b[0]; if (b[1] < y0) y0 = b[1]; if (b[2] > x1) x1 = b[2]; if (b[3] > y1) y1 = b[3]; }
    const pk = V.pk;
    out.x = V.rx + x0 / pk; out.y = V.ry + y0 / pk; out.w = (x1 - x0) / pk; out.h = (y1 - y0) / pk;
    return out;
  }
  function whenIdle() {
    if (!S.act) return Promise.resolve();
    return new Promise((r) => idleWaiters.push(r));
  }
  function destroy() {
    if (S.destroyed) return;
    cut();
    S.destroyed = true;
    const list = idleWaiters.splice(0);
    for (const r of list) r();
    host.remove(api);
  }
  /** 出错：隐藏、动作以 'cut' 兑现（渲染器调）。 */
  function fail() {
    S.broken = true;
    try { cut(); } catch (e) { /* 回调里再出错也不管了 */ }
    const list = idleWaiters.splice(0);
    for (const r of list) r();
  }

  // 初始姿势（spawn 之后、第一帧之前 getAnchor 也有值）
  resetPose(P); poseToSkin(tpl.skel, P, W);

  const api = {
    id: tpl.id, ref,
    place, playAction, setState, getAnchor, restAnchor, bounds, whenIdle, destroy,
    get restTop() { return S.fy + (tpl.partTop - tpl.footY) * S.u; },
    setFacing(f) { if (f !== 1 && f !== -1) return; S.face = f; S.flip = f * tpl.faceDrawn; host.kick(); },
    /** 敌人变体（小样调参 / 单测）：换一套模板级参数（compile.js compileLook 的结果）和 / 或个体微差，立即生效（体型、整体缩放、节奏、着色）。 */
    setVariant(compiled, jit) {
      if (!VAR.tv) return false;
      setVariant(compiled, jit);
      if (S.placed) S.u = (S.figH * S.s * tpl.fitK * VAR.k) / tpl.figRef;
      host.kick();
      return true;
    },
    /** 变体参数（只读：单测 / 小样）：{ jit, k, t, U }。 */
    get variant() { return VAR.tv ? { jit: VAR.j, k: VAR.k, t: VAR.t, U: VAR.U, look: VAR.tv.look, tier: VAR.tv.tier || 0 } : null; },
    setTint(r, g, b, a) { S.tR = +r || 0; S.tG = +g || 0; S.tB = +b || 0; S.tA = a > 0 ? Math.min(1, +a) : 0; host.kick(); },
    flash(peak = 0.75, dur = 0.1) { S.flPeak = +peak; S.flDur = dur > 0 ? +dur : 0.1; S.flT = 0; host.kick(); },
    setAlpha(a) { S.alpha = clamp01(+a); host.kick(); },
    setVisible(on) { S.visible = !!on; host.kick(); },
    /** rig 里有没有这个动作（适配器按招式选 attack_<招式> / transform 用）。 */
    hasAction(name) { return !!tpl.actions[name]; },
    /** 生动性反应（见文件头）：'aim' {on, x, y} / 'glance' {x, y} / 'vitals' {low}。值没变不 kick。 */
    react(kind, o) {
      o = o || {};
      const still = !!(host.still && host.still());     // 省电：直接到位（画一帧），不放过程；看一眼这种纯过程的反应不放
      if (kind === 'aim') {
        const to = o.on ? 1 : 0;
        if (Number.isFinite(o.x) && Number.isFinite(o.y)) { S.aimX = +o.x; S.aimY = +o.y; }
        if (to !== S.leanTo || (still && S.lean !== to)) { S.leanTo = to; if (still) S.lean = to; host.kick(); }
      } else if (kind === 'glance') {
        if (still || S.state !== 'idle' || S.glT >= 0) return;
        S.glX = +o.x || 0; S.glY = +o.y || 0; S.glT = 0; S.glNod = false; host.kick();
      } else if (kind === 'mode') {
        const to = o.name || null;
        if (to === S.modeTo && !((still || !host.live()) && (S.mode !== to || S.modeK !== (to ? 1 : 0)))) return;
        S.modeTo = to;
        if (still || !host.live()) { S.mode = to; S.modeK = to ? 1 : 0; c.mode = S.mode; c.modeK = S.modeK; }   // 省电 / 速度 0（快进）/ 停用：直接到位
        host.kick();
      } else if (kind === 'level') {   // 连续量（千灯灯数 / 衡的秤倾）：线性逼近，省电 / 速度 0 / 停用直接到位
        const to = Number.isFinite(+o.v) ? +o.v : 0;
        if (to === S.levelTo && !((still || !host.live()) && S.level !== to)) return;
        S.levelTo = to;
        if (still || !host.live() || o.snap) { S.level = to; c.level = to; }
        host.kick();
      } else if (kind === 'vitals') {
        const to = o.low ? 1 : 0;
        if (to !== S.breathTo || (still && S.breath !== to)) { S.breathTo = to; if (still) S.breath = to; host.kick(); }
      }
    },
    setFace(name) {
      if (name == null) S.faceMode = AUTO_FACE;
      else { const f = tpl.faces.fi[name]; S.faceMode = f === undefined ? NO_FACE : f; }
      host.kick();
    },
    get state() { return S.state; },
    get action() { return S.act ? S.act.name : null; },
    get placed() { return S.placed; },
    get y() { return S.fy + S.offY; },
    get lunged() { return S.baseX !== 0 || S.baseY !== 0 || (S.travelOn && (S.dX !== 0 || S.dY !== 0)); },
    // —— 渲染器内部用 ——
    _update: update, _draw: draw, _drawShadow: drawShadow, _ffwd: fastForward, _fail: fail,
    /** 本帧画过的设备像素包围盒 [x0, y0, x1, y1]（含残影；统一渲染按它做演员整体着色的范围）。 */
    _box(out) { out[0] = S.bx0; out[1] = S.by0; out[2] = S.bx1; out[3] = S.by1; return out; },
    _visible() { return S.placed && S.visible && !S.broken && !(S.state === 'dead' && !S.act) && S.alpha * S.oAlpha > 0.003; },
    /** 舞台着色要的量：脚底（含前冲）、缩放、身高、星魂程度、行动中。 */
    _look: {
      get x() { return S.fx + S.offX; }, get y() { return S.fy + S.offY; }, get s() { return S.s; }, get figH() { return S.figH; },
      get downK() { return S.downK; }, get acting() { return !!S.act; }, get lean() { return S.lean; }, get breath() { return S.breath; },
    },
    _gpu: { inst, finst, ginst, shInst, binst },
    _alive() { return S.placed && S.visible && !S.broken && !S.destroyed && S.state !== 'dead'; },
    _busy() {
      if (S.destroyed || S.broken) return false;
      return !!S.act || S.hot > 0 || S.blinkT >= 0 || S.carryT >= 0 || S.flT >= 0 || S.glT >= 0 || S.lean !== S.leanTo || S.breath !== S.breathTo || S.mode !== S.modeTo || (S.mode !== null && S.modeK < 1) || S.level !== S.levelTo;
    },
    _dbg: { P, W, VIEW, S, c, tpl },
  };
  return api;
}
